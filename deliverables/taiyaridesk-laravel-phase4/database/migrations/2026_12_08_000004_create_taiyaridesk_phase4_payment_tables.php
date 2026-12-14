<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('carts', function (Blueprint $table) {
            $table->id();
            $table->foreignId('user_id')->unique()->constrained('users')->cascadeOnDelete();
            $table->string('coupon_code', 40)->nullable();
            $table->timestamps();
        });

        Schema::create('cart_items', function (Blueprint $table) {
            $table->id();
            $table->foreignId('cart_id')->constrained('carts')->cascadeOnDelete();
            $table->enum('product_type', [
                'course',
                'test_series',
                'mock_test',
                'pdf_material',
                'material_bundle',
                'subscription_plan',
            ]);
            $table->unsignedBigInteger('product_id');
            $table->unsignedInteger('quantity')->default(1);
            $table->timestamp('added_at')->useCurrent();
            $table->unique(['cart_id', 'product_type', 'product_id']);
        });

        Schema::create('paid_material_catalog', function (Blueprint $table) {
            $table->id();
            $table->foreignId('material_id')->unique()->constrained('study_materials')->cascadeOnDelete();
            $table->unsignedBigInteger('price_paise')->default(0);
            $table->unsignedBigInteger('discount_price_paise')->default(0);
            $table->unsignedSmallInteger('tax_rate_bps')->default(0);
            $table->unsignedInteger('max_downloads')->nullable()->default(5);
            $table->unsignedInteger('validity_days')->nullable()->default(365);
            $table->boolean('is_active')->default(true);
            $table->timestamps();
        });

        Schema::create('subscription_plans', function (Blueprint $table) {
            $table->id();
            $table->string('slug', 120)->unique();
            $table->string('name_en', 160);
            $table->string('name_hi', 160);
            $table->text('description_en')->nullable();
            $table->text('description_hi')->nullable();
            $table->enum('billing_cycle', ['monthly', 'quarterly', 'annual', 'custom'])->default('quarterly');
            $table->unsignedInteger('duration_days')->default(90);
            $table->unsignedBigInteger('price_paise');
            $table->unsignedBigInteger('discount_price_paise')->default(0);
            $table->unsignedSmallInteger('tax_rate_bps')->default(0);
            $table->boolean('includes_all_courses')->default(false);
            $table->boolean('includes_all_test_series')->default(true);
            $table->boolean('includes_all_pdfs')->default(false);
            $table->unsignedInteger('attempt_limit_bonus')->default(0);
            $table->boolean('is_featured')->default(false);
            $table->boolean('is_active')->default(true);
            $table->integer('sort_order')->default(0);
            $table->timestamps();
        });

        Schema::create('orders', function (Blueprint $table) {
            $table->id();
            $table->string('order_number', 64)->unique();
            $table->foreignId('user_id')->constrained('users')->cascadeOnDelete();
            $table->enum('status', [
                'pending',
                'payment_processing',
                'paid',
                'failed',
                'cancelled',
                'partially_refunded',
                'refunded',
            ])->default('pending');
            $table->char('currency', 3)->default('INR');
            $table->unsignedBigInteger('original_paise')->default(0);
            $table->unsignedBigInteger('discount_paise')->default(0);
            $table->unsignedBigInteger('taxable_paise')->default(0);
            $table->unsignedBigInteger('cgst_paise')->default(0);
            $table->unsignedBigInteger('sgst_paise')->default(0);
            $table->unsignedBigInteger('igst_paise')->default(0);
            $table->unsignedBigInteger('tax_paise')->default(0);
            $table->unsignedBigInteger('wallet_applied_paise')->default(0);
            $table->unsignedBigInteger('final_paise')->default(0);
            $table->unsignedBigInteger('refunded_paise')->default(0);
            $table->unsignedBigInteger('coupon_id')->nullable();
            $table->string('coupon_code', 40)->nullable();
            $table->string('billing_name', 160);
            $table->string('billing_email', 160);
            $table->string('billing_address', 255)->default('');
            $table->string('billing_state', 20)->default('');
            $table->string('billing_pin', 16)->default('');
            $table->string('billing_gstin', 20)->default('');
            $table->string('gateway_provider', 32)->default('razorpay');
            $table->string('gateway_order_id', 120)->nullable()->unique();
            $table->string('gateway_payment_id', 120)->nullable();
            $table->string('idempotency_key', 120)->nullable()->unique();
            $table->timestamp('paid_at')->nullable();
            $table->timestamps();
            $table->index(['user_id', 'status']);
            $table->index(['created_at', 'status']);
        });

        Schema::create('order_items', function (Blueprint $table) {
            $table->id();
            $table->foreignId('order_id')->constrained('orders')->cascadeOnDelete();
            $table->string('product_type', 32);
            $table->unsignedBigInteger('product_id');
            $table->string('title_en', 200);
            $table->string('title_hi', 200);
            $table->unsignedInteger('quantity')->default(1);
            $table->unsignedBigInteger('unit_price_paise');
            $table->unsignedBigInteger('original_paise');
            $table->unsignedBigInteger('discount_paise')->default(0);
            $table->unsignedBigInteger('taxable_paise')->default(0);
            $table->unsignedSmallInteger('tax_rate_bps')->default(0);
            $table->unsignedBigInteger('cgst_paise')->default(0);
            $table->unsignedBigInteger('sgst_paise')->default(0);
            $table->unsignedBigInteger('igst_paise')->default(0);
            $table->unsignedBigInteger('tax_paise')->default(0);
            $table->unsignedBigInteger('final_paise');
            $table->unsignedInteger('validity_days')->nullable();
            $table->index(['product_type', 'product_id']);
        });

        Schema::create('payments', function (Blueprint $table) {
            $table->id();
            $table->foreignId('order_id')->constrained('orders')->cascadeOnDelete();
            $table->foreignId('user_id')->constrained('users')->cascadeOnDelete();
            $table->string('gateway', 32)->default('razorpay');
            $table->enum('gateway_mode', ['test', 'live'])->default('test');
            $table->string('gateway_order_id', 120);
            $table->string('gateway_payment_id', 120)->nullable()->unique();
            $table->string('gateway_signature', 255)->nullable();
            $table->unsignedBigInteger('amount_paise');
            $table->char('currency', 3)->default('INR');
            $table->string('method', 40)->default('');
            $table->enum('status', ['created', 'authorized', 'captured', 'failed', 'cancelled', 'refunded'])->default('created');
            $table->string('verified_via', 40)->nullable();
            $table->timestamp('verified_at')->nullable();
            $table->string('failure_reason', 255)->default('');
            $table->timestamps();
            $table->index('gateway_order_id');
        });

        Schema::create('payment_webhook_events', function (Blueprint $table) {
            $table->id();
            $table->string('gateway', 32)->default('razorpay');
            $table->string('gateway_event_id', 120)->unique();
            $table->string('event_type', 80);
            $table->boolean('signature_valid')->default(false);
            $table->char('payload_hash', 64);
            $table->string('status', 40)->default('received');
            $table->string('error_message', 255)->default('');
            $table->timestamp('received_at')->useCurrent();
            $table->timestamp('processed_at')->nullable();
        });

        Schema::create('subscriptions', function (Blueprint $table) {
            $table->id();
            $table->foreignId('user_id')->constrained('users')->cascadeOnDelete();
            $table->foreignId('plan_id')->constrained('subscription_plans')->cascadeOnDelete();
            $table->foreignId('order_id')->nullable()->constrained('orders')->nullOnDelete();
            $table->enum('status', ['active', 'expired', 'revoked', 'cancelled'])->default('active');
            $table->timestamp('starts_at')->useCurrent();
            $table->timestamp('expires_at');
            $table->boolean('cancel_renewal_requested')->default(false);
            $table->timestamp('cancelled_at')->nullable();
            $table->timestamps();
            $table->index(['user_id', 'status', 'expires_at']);
        });

        Schema::create('user_product_entitlements', function (Blueprint $table) {
            $table->id();
            $table->foreignId('user_id')->constrained('users')->cascadeOnDelete();
            $table->string('product_type', 32);
            $table->unsignedBigInteger('product_id');
            $table->foreignId('order_id')->nullable()->constrained('orders')->nullOnDelete();
            $table->enum('status', ['active', 'expired', 'revoked'])->default('active');
            $table->unsignedInteger('downloads_used')->default(0);
            $table->unsignedInteger('max_downloads')->nullable();
            $table->timestamp('starts_at')->useCurrent();
            $table->timestamp('expires_at')->nullable();
            $table->timestamp('revoked_at')->nullable();
            $table->timestamps();
            $table->index(['user_id', 'product_type', 'product_id', 'status'], 'idx_entitlement_lookup');
        });

        Schema::create('coupons', function (Blueprint $table) {
            $table->id();
            $table->string('code', 40)->unique();
            $table->string('title_en', 160);
            $table->string('title_hi', 160);
            $table->enum('discount_type', ['percentage', 'fixed'])->default('percentage');
            $table->unsignedBigInteger('discount_value');
            $table->unsignedBigInteger('min_order_paise')->default(0);
            $table->unsignedBigInteger('max_discount_paise')->nullable();
            $table->boolean('first_purchase_only')->default(false);
            $table->string('applicable_product_type', 40)->default('all');
            $table->unsignedBigInteger('applicable_product_id')->nullable();
            $table->timestamp('starts_at')->nullable();
            $table->timestamp('expires_at')->nullable();
            $table->unsignedInteger('total_usage_limit')->nullable();
            $table->unsignedInteger('per_user_limit')->nullable()->default(1);
            $table->boolean('is_active')->default(true);
            $table->timestamps();
        });

        Schema::create('coupon_redemptions', function (Blueprint $table) {
            $table->id();
            $table->foreignId('coupon_id')->constrained('coupons')->cascadeOnDelete();
            $table->foreignId('user_id')->constrained('users')->cascadeOnDelete();
            $table->foreignId('order_id')->unique()->constrained('orders')->cascadeOnDelete();
            $table->unsignedBigInteger('discount_paise');
            $table->enum('status', ['applied', 'reversed'])->default('applied');
            $table->timestamps();
        });

        Schema::create('invoices', function (Blueprint $table) {
            $table->id();
            $table->string('invoice_number', 64)->unique();
            $table->foreignId('order_id')->unique()->constrained('orders')->cascadeOnDelete();
            $table->foreignId('user_id')->constrained('users')->cascadeOnDelete();
            $table->string('billing_name', 160);
            $table->string('billing_email', 160);
            $table->string('billing_address', 255)->default('');
            $table->string('billing_state', 20)->default('');
            $table->string('billing_pin', 16)->default('');
            $table->string('billing_gstin', 20)->default('');
            $table->string('seller_name', 160);
            $table->string('seller_address', 255);
            $table->string('seller_gstin', 20)->default('');
            $table->unsignedBigInteger('original_paise')->default(0);
            $table->unsignedBigInteger('discount_paise')->default(0);
            $table->unsignedBigInteger('taxable_paise')->default(0);
            $table->unsignedBigInteger('cgst_paise')->default(0);
            $table->unsignedBigInteger('sgst_paise')->default(0);
            $table->unsignedBigInteger('igst_paise')->default(0);
            $table->unsignedBigInteger('tax_paise')->default(0);
            $table->unsignedBigInteger('wallet_applied_paise')->default(0);
            $table->unsignedBigInteger('final_paise')->default(0);
            $table->timestamp('issued_at')->useCurrent();
        });

        Schema::create('refund_requests', function (Blueprint $table) {
            $table->id();
            $table->foreignId('order_id')->constrained('orders')->cascadeOnDelete();
            $table->foreignId('user_id')->constrained('users')->cascadeOnDelete();
            $table->unsignedBigInteger('requested_paise');
            $table->text('reason');
            $table->enum('status', ['requested', 'approved', 'rejected', 'refunded'])->default('requested');
            $table->string('admin_note', 255)->default('');
            $table->foreignId('reviewed_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestamp('reviewed_at')->nullable();
            $table->timestamps();
        });

        Schema::create('refunds', function (Blueprint $table) {
            $table->id();
            $table->foreignId('refund_request_id')->nullable()->constrained('refund_requests')->nullOnDelete();
            $table->foreignId('order_id')->constrained('orders')->cascadeOnDelete();
            $table->foreignId('payment_id')->constrained('payments')->cascadeOnDelete();
            $table->foreignId('user_id')->constrained('users')->cascadeOnDelete();
            $table->string('gateway_refund_id', 120)->unique();
            $table->unsignedBigInteger('amount_paise');
            $table->enum('refund_type', ['full', 'partial'])->default('full');
            $table->string('status', 40)->default('processed');
            $table->boolean('entitlements_revoked')->default(false);
            $table->string('reason', 255)->default('');
            $table->foreignId('processed_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestamp('processed_at')->nullable();
            $table->timestamps();
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('refunds');
        Schema::dropIfExists('refund_requests');
        Schema::dropIfExists('invoices');
        Schema::dropIfExists('coupon_redemptions');
        Schema::dropIfExists('coupons');
        Schema::dropIfExists('user_product_entitlements');
        Schema::dropIfExists('subscriptions');
        Schema::dropIfExists('payment_webhook_events');
        Schema::dropIfExists('payments');
        Schema::dropIfExists('order_items');
        Schema::dropIfExists('orders');
        Schema::dropIfExists('subscription_plans');
        Schema::dropIfExists('paid_material_catalog');
        Schema::dropIfExists('cart_items');
        Schema::dropIfExists('carts');
    }
};
