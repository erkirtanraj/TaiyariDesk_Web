<?php

namespace App\\Services;

use Illuminate\\Support\\Facades\\DB;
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

            if ($gatewayPaymentId === '' || $verifiedAmountPaise <= 0) {
                throw new RuntimeException('A valid gateway payment ID and positive verified amount are required.');
            }
            if ($order->currency !== 'INR' || (int) $order->final_paise !== $verifiedAmountPaise) {
                throw new RuntimeException('Payment currency or amount does not match the server order.');
            }

            $payment = DB::table('payments')
                ->where('order_id', $orderId)
                ->lockForUpdate()
                ->first();

            if (! $payment) {
                throw new RuntimeException('Payment record not found for this order.');
            }
            if (
                $payment->gateway !== 'razorpay'
                || $payment->currency !== 'INR'
                || (int) $payment->amount_paise !== $verifiedAmountPaise
                || $payment->gateway_order_id !== $order->gateway_order_id
            ) {
                throw new RuntimeException('Payment gateway order, currency, or amount does not match the local payment record.');
            }

            // Idempotent duplicate delivery is accepted only for the exact payment
            // that already settled this order. A different payment ID is a conflict.
            if ($order->status === 'paid') {
                if (
                    $payment->status !== 'captured'
                    || $order->gateway_payment_id !== $gatewayPaymentId
                    || $payment->gateway_payment_id !== $gatewayPaymentId
                ) {
                    throw new RuntimeException('Order is already settled by a different or non-captured payment.');
                }

                $existingInvoice = DB::table('invoices')->where('order_id', $orderId)->first();

                return [
                    'already_settled' => true,
                    'order_number' => $order->order_number,
                    'invoice_number' => $existingInvoice?->invoice_number,
                ];
            }

            // Do not allow a late captured event to revive failed, cancelled, or
            // refunded orders. A separate audited recovery flow must reopen them.
            if (! in_array($order->status, ['pending', 'payment_processing'], true)) {
                throw new RuntimeException('Order is not in a payable state and cannot be settled.');
            }
            if (in_array($payment->status, ['failed', 'cancelled', 'refunded'], true)) {
                throw new RuntimeException('This payment is not eligible for settlement.');
            }
            if (
                $payment->gateway_payment_id !== null
                && $payment->gateway_payment_id !== ''
                && $payment->gateway_payment_id !== $gatewayPaymentId
            ) {
                throw new RuntimeException('Local payment is already associated with a different gateway payment ID.');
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
                        DB::table('subscriptions')->insertOrIgnore([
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
                    DB::table('user_product_entitlements')->insertOrIgnore([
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
        }, 3);
    }
}
