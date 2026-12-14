<?php

namespace App\Services;

use Illuminate\Support\Facades\DB;
use RuntimeException;

/**
 * Transactional Order Settlement & Entitlement Activation Service.
 * Reuses Phase 3 course_enrollments and Phase 2/4 product entitlements with strict idempotency.
 */
class OrderSettlementService
{
    public function settleVerifiedPayment(
        int $orderId,
        string $gatewayPaymentId,
        string $gatewaySignature,
        int $verifiedAmountPaise,
        string $method,
        string $verifiedVia
    ): array {
        return DB::transaction(function () use (
            $orderId,
            $gatewayPaymentId,
            $gatewaySignature,
            $verifiedAmountPaise,
            $method,
            $verifiedVia
        ) {
            $order = DB::table('orders')->where('id', $orderId)->lockForUpdate()->first();
            if (! $order) {
                throw new RuntimeException('Order not found.');
            }
            if ((int) $order->final_paise !== $verifiedAmountPaise) {
                throw new RuntimeException('Payment amount mismatch detected against server order total.');
            }

            $payment = DB::table('payments')
                ->where('order_id', $orderId)
                ->lockForUpdate()
                ->first();

            if (! $payment) {
                throw new RuntimeException('Payment record not found for this order.');
            }
            if ((int) $payment->amount_paise !== $verifiedAmountPaise) {
                throw new RuntimeException('Payment amount mismatch detected against the payment record.');
            }
            if ($payment->status === 'failed' || $payment->status === 'cancelled' || $payment->status === 'refunded') {
                throw new RuntimeException('This payment is not eligible for settlement.');
            }
            if ($order->status === 'paid') {
                $existingInvoice = DB::table('invoices')->where('order_id', $orderId)->first();
                return [
                    'already_settled' => true,
                    'order_number' => $order->order_number,
                    'invoice_number' => $existingInvoice?->invoice_number,
                ];
            }

            DB::table('payments')
                ->where('id', $payment->id)
                ->update([
                    'gateway_payment_id' => $gatewayPaymentId,
                    'gateway_signature' => $gatewaySignature,
                    'method' => $method,
                    'status' => 'captured',
                    'verified_via' => $verifiedVia,
                    'verified_at' => now(),
                    'updated_at' => now(),
                ]);

            DB::table('orders')->where('id', $orderId)->update([
                'status' => 'paid',
                'gateway_payment_id' => $gatewayPaymentId,
                'paid_at' => now(),
                'updated_at' => now(),
            ]);

            // Record atomic coupon redemption if applicable
            if ($order->coupon_id && (int) $order->discount_paise > 0) {
                DB::table('coupon_redemptions')->insertOrIgnore([
                    'coupon_id' => $order->coupon_id,
                    'user_id' => $order->user_id,
                    'order_id' => $orderId,
                    'discount_paise' => $order->discount_paise,
                    'status' => 'applied',
                    'created_at' => now(),
                    'updated_at' => now(),
                ]);
            }

            // Activate entitlements across Courses (Phase 3), Test Series/Tests (Phase 2), PDFs & Subscriptions
            $items = DB::table('order_items')->where('order_id', $orderId)->get();
            foreach ($items as $item) {
                if ($item->product_type === 'course') {
                    DB::table('course_enrollments')->updateOrInsert(
                        ['user_id' => $order->user_id, 'course_id' => $item->product_id],
                        [
                            'enrollment_source' => 'razorpay_verified',
                            'payment_order_ref' => $order->order_number,
                            'status' => 'active',
                            'enrolled_at' => now(),
                            'expires_at' => $item->validity_days ? now()->addDays((int) $item->validity_days) : null,
                            'updated_at' => now(),
                        ]
                    );
                } elseif ($item->product_type === 'subscription_plan') {
                    $plan = DB::table('subscription_plans')->where('id', $item->product_id)->first();
                    if ($plan) {
                        DB::table('subscriptions')->insert([
                            'user_id' => $order->user_id,
                            'plan_id' => $plan->id,
                            'order_id' => $orderId,
                            'status' => 'active',
                            'starts_at' => now(),
                            'expires_at' => now()->addDays((int) $plan->duration_days),
                            'created_at' => now(),
                            'updated_at' => now(),
                        ]);
                    }
                } else {
                    DB::table('user_product_entitlements')->insert([
                        'user_id' => $order->user_id,
                        'product_type' => $item->product_type,
                        'product_id' => $item->product_id,
                        'order_id' => $orderId,
                        'status' => 'active',
                        'expires_at' => $item->validity_days ? now()->addDays((int) $item->validity_days) : null,
                        'created_at' => now(),
                        'updated_at' => now(),
                    ]);
                }
            }

            // Issue GST-ready sequential invoice
            $invoiceNumber = sprintf('TD-INV-%s-%06d', now()->format('Y'), $orderId);
            DB::table('invoices')->insertOrIgnore([
                'invoice_number' => $invoiceNumber,
                'order_id' => $orderId,
                'user_id' => $order->user_id,
                'billing_name' => $order->billing_name,
                'billing_email' => $order->billing_email,
                'billing_address' => $order->billing_address,
                'billing_state' => $order->billing_state,
                'billing_pin' => $order->billing_pin,
                'billing_gstin' => $order->billing_gstin,
                'seller_name' => (string) config('taiyaridesk.seller_name', 'TaiyariDesk Education Services'),
                'seller_address' => (string) config('taiyaridesk.seller_address', 'Ranchi, Jharkhand'),
                'seller_gstin' => (string) config('taiyaridesk.seller_gstin', ''),
                'original_paise' => $order->original_paise,
                'discount_paise' => $order->discount_paise,
                'taxable_paise' => $order->taxable_paise,
                'cgst_paise' => $order->cgst_paise,
                'sgst_paise' => $order->sgst_paise,
                'igst_paise' => $order->igst_paise,
                'tax_paise' => $order->tax_paise,
                'wallet_applied_paise' => $order->wallet_applied_paise,
                'final_paise' => $order->final_paise,
                'issued_at' => now(),
            ]);

            return [
                'already_settled' => false,
                'order_number' => $order->order_number,
                'invoice_number' => $invoiceNumber,
            ];
        });
    }
}
