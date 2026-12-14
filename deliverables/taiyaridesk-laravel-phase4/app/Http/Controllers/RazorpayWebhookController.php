<?php

namespace App\Http\Controllers;

use App\Services\OrderSettlementService;
use App\Services\RazorpayService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;

/**
 * Idempotent Razorpay Webhook Receiver (CSRF-exempt route, raw-body HMAC-SHA256 verified).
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
        $eventType = (string) ($payload['event'] ?? 'unknown');
        $eventId = (string) ($request->header('X-Razorpay-Event-Id') ?: ($payload['id'] ?? 'evt_' . substr($payloadHash, 0, 24)));

        // Duplicate webhook protection via unique gateway_event_id
        $existing = DB::table('payment_webhook_events')->where('gateway_event_id', $eventId)->first();
        if ($existing) {
            return response()->json(['received' => true, 'duplicate' => true]);
        }

        DB::table('payment_webhook_events')->insert([
            'gateway' => 'razorpay',
            'gateway_event_id' => $eventId,
            'event_type' => $eventType,
            'signature_valid' => true,
            'payload_hash' => $payloadHash,
            'status' => 'received',
            'received_at' => now(),
        ]);

        $entity = $payload['payload']['payment']['entity'] ?? [];
        $gatewayOrderId = (string) ($entity['order_id'] ?? '');
        $gatewayPaymentId = (string) ($entity['id'] ?? '');
        $amountPaise = (int) ($entity['amount'] ?? 0);
        $method = (string) ($entity['method'] ?? 'razorpay');

        if ($gatewayOrderId !== '' && in_array($eventType, ['payment.captured', 'order.paid'], true)) {
            $order = DB::table('orders')->where('gateway_order_id', $gatewayOrderId)->first();
            if ($order) {
                $this->settlement->settleVerifiedPayment(
                    (int) $order->id,
                    $gatewayPaymentId,
                    'webhook_verified',
                    $amountPaise,
                    $method,
                    'razorpay_webhook'
                );
            }
        } elseif ($gatewayOrderId !== '' && $eventType === 'payment.failed') {
            DB::table('orders')
                ->where('gateway_order_id', $gatewayOrderId)
                ->whereIn('status', ['pending', 'payment_processing'])
                ->update(['status' => 'failed', 'updated_at' => now()]);
        }

        DB::table('payment_webhook_events')
            ->where('gateway_event_id', $eventId)
            ->update(['status' => 'processed', 'processed_at' => now()]);

        return response()->json(['received' => true, 'duplicate' => false]);
    }
}
