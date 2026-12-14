<?php

namespace App\Services;

use Illuminate\Support\Facades\Http;
use RuntimeException;

/**
 * Production Razorpay Standard Checkout, Signature Verification & Refund Service.
 * Secrets are strictly read from config('services.razorpay.*') (env-backed) and never exposed to Blade/JS.
 */
class RazorpayService
{
    private string $keyId;
    private string $keySecret;
    private string $webhookSecret;
    private string $mode;

    public function __construct()
    {
        $this->keyId = (string) config('services.razorpay.key_id', '');
        $this->keySecret = (string) config('services.razorpay.key_secret', '');
        $this->webhookSecret = (string) config('services.razorpay.webhook_secret', '');
        $this->mode = (string) config('services.razorpay.mode', 'test');
    }

    public function publicCheckoutConfig(): array
    {
        return [
            'key_id' => $this->keyId,
            'mode' => $this->mode,
            'currency' => 'INR',
        ];
    }

    /**
     * Create a server-authoritative Razorpay Order in integer paise.
     */
    public function createOrder(int $amountPaise, string $receipt, array $notes = []): array
    {
        if ($amountPaise < 100) {
            throw new RuntimeException('Minimum Razorpay order amount is 100 paise (INR 1.00).');
        }
        if ($this->keyId === '' || $this->keySecret === '') {
            throw new RuntimeException('Razorpay credentials are not configured in server environment.');
        }

        $response = Http::withBasicAuth($this->keyId, $this->keySecret)
            ->timeout(15)
            ->post('https://api.razorpay.com/v1/orders', [
                'amount' => $amountPaise,
                'currency' => 'INR',
                'receipt' => $receipt,
                'notes' => $notes,
            ]);

        if (! $response->successful()) {
            throw new RuntimeException('Razorpay order creation failed: ' . $response->body());
        }

        return $response->json();
    }

    /**
     * Timing-safe HMAC-SHA256 verification of Checkout payment signature.
     */
    public function verifyCheckoutSignature(string $orderId, string $paymentId, string $signature): bool
    {
        if ($this->keySecret === '' || $orderId === '' || $paymentId === '' || $signature === '') {
            return false;
        }
        $expected = hash_hmac('sha256', $orderId . '|' . $paymentId, $this->keySecret);
        return hash_equals($expected, $signature);
    }

    /**
     * Timing-safe HMAC-SHA256 verification of raw Razorpay webhook body.
     */
    public function verifyWebhookSignature(string $rawBody, string $signature): bool
    {
        if ($this->webhookSecret === '' || $signature === '') {
            return false;
        }
        $expected = hash_hmac('sha256', $rawBody, $this->webhookSecret);
        return hash_equals($expected, $signature);
    }

    /**
     * Initiate a full or partial refund directly through Razorpay API.
     */
    public function refundPayment(string $paymentId, int $amountPaise, array $notes = []): array
    {
        $response = Http::withBasicAuth($this->keyId, $this->keySecret)
            ->timeout(15)
            ->post("https://api.razorpay.com/v1/payments/{$paymentId}/refund", [
                'amount' => $amountPaise,
                'notes' => $notes,
            ]);

        if (! $response->successful()) {
            throw new RuntimeException('Razorpay refund failed: ' . $response->body());
        }

        return $response->json();
    }
}
