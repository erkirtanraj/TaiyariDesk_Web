<?php

namespace App\\Http\\Controllers;

use App\\Services\\OrderSettlementService;
use App\\Services\\RazorpayService;
use Illuminate\\Http\\JsonResponse;
use Illuminate\\Http\\Request;
use Illuminate\\Support\\Facades\\DB;
use RuntimeException;
use Throwable;

/**
 * Razorpay webhook receiver.
 *
 * Settlement is driven by payment.captured, whose payload contains the
 * payment entity. order.paid is acknowledged as an informational event only.
 */
class RazorpayWebhookController extends Controller
{
    public function __construct(
        private RazorpayService $razorpay,
        private OrderSettlementService $settlement
    ) {}

    public function handle(Request $request): JsonResponse
    {
        $rawBody = $request->getContent();
        $signature = (string) $request->header('X-Razorpay-Signature', '');
        $payloadHash = hash('sha256', $rawBody);

        if (! $this->razorpay->verifyWebhookSignature($rawBody, $signature)) {
            DB::table('payment_webhook_events')->insertOrIgnore([
                'gateway' => 'razorpay',
                'gateway_event_id' => 'invalid_' . substr($payloadHash, 0, 24) . '_' . time(),
                'event_type' => 'signature.invalid',
                'signature_valid' => false,
                'payload_hash' => $payloadHash,
                'status' => 'rejected',
                'error_message' => 'Invalid X-Razorpay-Signature header',
                'received_at' => now(),
            ]);

            return response()->json(['error' => 'Invalid webhook signature.'], 401);
        }

        $payload = json_decode($rawBody, true);
        if (! is_array($payload) || ! is_string($payload['event'] ?? null)) {
            return response()->json(['error' => 'Invalid JSON webhook payload.'], 400);
        }

        $eventType = $payload['event'];
        $eventId = (string) (
            $request->header('X-Razorpay-Event-Id')
            ?: ($payload['id'] ?? 'evt_' . substr($payloadHash, 0, 24))
        );

        if ($eventId === '') {
            $eventId = 'evt_' . substr($payloadHash, 0, 24);
        }
        if (strlen($eventId) > 120) {
            $eventId = 'evt_' . hash('sha256', $eventId);
        }

        // Persist receipt before processing so a rolled-back settlement can be retried.
        DB::table('payment_webhook_events')->insertOrIgnore([
            'gateway' => 'razorpay',
            'gateway_event_id' => $eventId,
            'event_type' => $eventType,
            'signature_valid' => true,
            'payload_hash' => $payloadHash,
            'status' => 'received',
            'error_message' => '',
            'received_at' => now(),
        ]);

        try {
            $result = DB::transaction(function () use ($eventId, $eventType, $payload, $payloadHash) {
                $event = DB::table('payment_webhook_events')
                    ->where('gateway_event_id', $eventId)
                    ->lockForUpdate()
                    ->first();

                if (! $event) {
                    throw new RuntimeException('Webhook event could not be recorded.');
                }

                // Razorpay event IDs are immutable: never process a different body under
                // an event ID that has already been claimed.
                if (
                    ! $event->signature_valid
                    || ! hash_equals((string) $event->payload_hash, $payloadHash)
                    || $event->event_type !== $eventType
                ) {
                    return ['conflict' => true, 'duplicate' => false];
                }

                if ($event->status === 'processed') {
                    return ['conflict' => false, 'duplicate' => true];
                }

                DB::table('payment_webhook_events')
                    ->where('id', $event->id)
                    ->update([
                        'status' => 'processing',
                        'error_message' => '',
                    ]);

                if ($eventType === 'payment.captured') {
                    $entity = $payload['payload']['payment']['entity'] ?? null;
                    if (! is_array($entity)) {
                        throw new RuntimeException('Captured payment webhook is missing its payment entity.');
                    }

                    $gatewayOrderId = (string) ($entity['order_id'] ?? '');
                    $gatewayPaymentId = (string) ($entity['id'] ?? '');
                    $amountPaise = filter_var($entity['amount'] ?? null, FILTER_VALIDATE_INT);
                    $currency = (string) ($entity['currency'] ?? '');
                    $method = (string) ($entity['method'] ?? 'razorpay');

                    if (
                        $gatewayOrderId === ''
                        || $gatewayPaymentId === ''
                        || $amountPaise === false
                        || $amountPaise <= 0
                        || $currency !== 'INR'
                    ) {
                        throw new RuntimeException('Captured payment webhook has invalid order, payment, amount, or currency details.');
                    }

                    $order = DB::table('orders')
                        ->where('gateway_order_id', $gatewayOrderId)
                        ->lockForUpdate()
                        ->first();

                    if (! $order) {
                        throw new RuntimeException('No local order matches the Razorpay order ID.');
                    }

                    $this->settlement->settleVerifiedPayment(
                        (int) $order->id,
                        $gatewayPaymentId,
                        'webhook_verified',
                        (int) $amountPaise,
                        $method,
                        'razorpay_webhook'
                    );
                } elseif ($eventType === 'payment.failed') {
                    $entity = $payload['payload']['payment']['entity'] ?? null;
                    if (! is_array($entity)) {
                        throw new RuntimeException('Failed payment webhook is missing its payment entity.');
                    }

                    $gatewayOrderId = (string) ($entity['order_id'] ?? '');
                    $gatewayPaymentId = (string) ($entity['id'] ?? '');
                    if ($gatewayOrderId !== '') {
                        $order = DB::table('orders')
                            ->where('gateway_order_id', $gatewayOrderId)
                            ->lockForUpdate()
                            ->first();

                        if ($order && in_array($order->status, ['pending', 'payment_processing'], true)) {
                            DB::table('orders')->where('id', $order->id)->update([
                                'status' => 'failed',
                                'updated_at' => now(),
                            ]);

                            DB::table('payments')
                                ->where('order_id', $order->id)
                                ->whereIn('status', ['created', 'authorized'])
                                ->update([
                                    'gateway_payment_id' => $gatewayPaymentId !== '' ? $gatewayPaymentId : null,
                                    'status' => 'failed',
                                    'failure_reason' => (string) ($entity['error_description'] ?? 'Payment failed'),
                                    'updated_at' => now(),
                                ]);
                        }
                    }
                }

                // order.paid and unrelated signed events are informational. Only
                // payment.captured carries the payment entity required for settlement.
                DB::table('payment_webhook_events')
                    ->where('id', $event->id)
                    ->update([
                        'status' => 'processed',
                        'processed_at' => now(),
                        'error_message' => '',
                    ]);

                return ['conflict' => false, 'duplicate' => false];
            }, 3);

            if ($result['conflict']) {
                return response()->json(['error' => 'Webhook event ID was already used with a different payload.'], 409);
            }

            return response()->json([
                'received' => true,
                'duplicate' => $result['duplicate'],
            ]);
        } catch (Throwable $exception) {
            // The settlement transaction rolls back first; retain the event as retryable.
            DB::table('payment_webhook_events')
                ->where('gateway_event_id', $eventId)
                ->where('status', '!=', 'processed')
                ->update([
                    'status' => 'failed',
                    'error_message' => mb_substr($exception->getMessage(), 0, 255),
                ]);

            report($exception);

            return response()->json(['error' => 'Webhook processing failed; retry is safe.'], 500);
        }
    }
}
