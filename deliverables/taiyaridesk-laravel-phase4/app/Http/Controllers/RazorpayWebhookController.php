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
 * The event row is retained when processing fails so Razorpay retries can
 * safely resume it. A row lock serializes concurrent deliveries of one event.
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
        if (! is_array($payload)) {
            return response()->json(['error' => 'Invalid JSON webhook payload.'], 400);
        }

        $eventType = (string) ($payload['event'] ?? 'unknown');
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

        // insertOrIgnore handles the unique event ID; non-processed rows remain retryable.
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
            $result = DB::transaction(function () use ($eventId, $eventType, $payload) {
                $event = DB::table('payment_webhook_events')
                    ->where('gateway_event_id', $eventId)
                    ->lockForUpdate()
                    ->first();

                if (! $event) {
                    throw new RuntimeException('Webhook event could not be recorded.');
                }

                if ($event->status === 'processed') {
                    return ['duplicate' => true];
                }

                DB::table('payment_webhook_events')
                    ->where('id', $event->id)
                    ->update([
                        'status' => 'processing',
                        'error_message' => '',
                    ]);

                $entity = $payload['payload']['payment']['entity'] ?? [];
                $gatewayOrderId = (string) ($entity['order_id'] ?? '');
                $gatewayPaymentId = (string) ($entity['id'] ?? '');
                $amountPaise = (int) ($entity['amount'] ?? 0);
                $method = (string) ($entity['method'] ?? 'razorpay');

                if (in_array($eventType, ['payment.captured', 'order.paid'], true)) {
                    if ($gatewayOrderId === '' || $gatewayPaymentId === '' || $amountPaise <= 0) {
                        throw new RuntimeException('Captured payment webhook is missing its payment/order/amount details.');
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
                        $amountPaise,
                        $method,
                        'razorpay_webhook'
                    );
                } elseif ($eventType === 'payment.failed') {
                    if ($gatewayOrderId !== '') {
                        DB::table('orders')
                            ->where('gateway_order_id', $gatewayOrderId)
                            ->whereIn('status', ['pending', 'payment_processing'])
                            ->update(['status' => 'failed', 'updated_at' => now()]);
                    }
                }

                // Unknown but valid events are acknowledged to avoid endless retries.
                DB::table('payment_webhook_events')
                    ->where('id', $event->id)
                    ->update([
                        'status' => 'processed',
                        'processed_at' => now(),
                        'error_message' => '',
                    ]);

                return ['duplicate' => false];
            }, 3);

            return response()->json([
                'received' => true,
                'duplicate' => $result['duplicate'],
            ]);
        } catch (Throwable $exception) {
            // Persist failure outside the rolled-back settlement transaction.
            DB::table('payment_webhook_events')
                ->where('gateway_event_id', $eventId)
                ->where('status', '!=', 'processed')
                ->update([
                    'status' => 'failed',
                    'error_message' => mb_substr($exception->getMessage(), 0, 255),
                ]);

            report($exception);

            // A non-2xx response asks Razorpay to retry; failed rows are retryable above.
            return response()->json(['error' => 'Webhook processing failed; retry is safe.'], 500);
        }
    }
}
