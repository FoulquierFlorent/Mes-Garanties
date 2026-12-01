package com.mesgaranties.app;

import com.android.billingclient.api.BillingClient;
import com.android.billingclient.api.BillingClientStateListener;
import com.android.billingclient.api.BillingFlowParams;
import com.android.billingclient.api.BillingResult;
import com.android.billingclient.api.PendingPurchasesParams;
import com.android.billingclient.api.ProductDetails;
import com.android.billingclient.api.Purchase;
import com.android.billingclient.api.QueryProductDetailsParams;
import com.android.billingclient.api.QueryPurchasesParams;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;
import java.util.List;

@CapacitorPlugin(name = "MesGarantiesPlayBilling")
public class MesGarantiesPlayBillingPlugin extends Plugin {
    private static final List<String> PRODUCTS = Arrays.asList("solo", "famille", "titane");
    private static final List<String> BASE_PLANS = Arrays.asList("monthly", "yearly");

    private BillingClient billing;
    private final List<ConnectionRequest> waiting = new ArrayList<>();
    private boolean connecting;
    private PluginCall purchaseCall;
    private String pendingProduct;

    private static boolean success(BillingResult result) {
        return result.getResponseCode() == BillingClient.BillingResponseCode.OK;
    }

    private static final class ConnectionRequest {
        final PluginCall call;
        final Runnable run;

        ConnectionRequest(PluginCall call, Runnable run) {
            this.call = call;
            this.run = run;
        }
    }

    @Override
    public void load() {
        billing = BillingClient.newBuilder(getContext())
            .setListener((result, purchases) -> getActivity().runOnUiThread(() -> onPurchase(result, purchases)))
            .enablePendingPurchases(PendingPurchasesParams.newBuilder().enableOneTimeProducts().build())
            .enableAutoServiceReconnection()
            .build();
    }

    private void withBilling(PluginCall call, Runnable run) {
        getActivity().runOnUiThread(() -> {
            if (billing.isReady()) {
                run.run();
                return;
            }
            waiting.add(new ConnectionRequest(call, run));
            if (connecting) return;
            connecting = true;
            billing.startConnection(new BillingClientStateListener() {
                @Override
                public void onBillingSetupFinished(BillingResult result) {
                    getActivity().runOnUiThread(() -> completeConnection(success(result)));
                }

                @Override
                public void onBillingServiceDisconnected() {
                    getActivity().runOnUiThread(() -> completeConnection(false));
                }
            });
        });
    }

    private void completeConnection(boolean ready) {
        connecting = false;
        List<ConnectionRequest> requests = new ArrayList<>(waiting);
        waiting.clear();
        for (ConnectionRequest request : requests) {
            if (ready) request.run.run();
            else request.call.reject("play_billing_unavailable");
        }
    }

    private QueryProductDetailsParams queryProducts(List<String> ids) {
        List<QueryProductDetailsParams.Product> products = new ArrayList<>();
        for (String id : ids) {
            products.add(QueryProductDetailsParams.Product.newBuilder()
                .setProductId(id).setProductType(BillingClient.ProductType.SUBS).build());
        }
        return QueryProductDetailsParams.newBuilder().setProductList(products).build();
    }

    private List<ProductDetails.SubscriptionOfferDetails> baseOffers(ProductDetails product) {
        List<ProductDetails.SubscriptionOfferDetails> offers = product.getSubscriptionOfferDetails();
        return offers == null ? Collections.emptyList() : offers;
    }

    private boolean isBaseOffer(ProductDetails.SubscriptionOfferDetails offer) {
        return offer.getOfferId() == null && BASE_PLANS.contains(offer.getBasePlanId());
    }

    @PluginMethod
    public void getProducts(PluginCall call) {
        withBilling(call, () -> billing.queryProductDetailsAsync(queryProducts(PRODUCTS), (result, response) -> {
            if (!success(result)) {
                call.reject("play_billing_products_unavailable");
                return;
            }
            JSArray offers = new JSArray();
            for (ProductDetails product : response.getProductDetailsList()) {
                for (ProductDetails.SubscriptionOfferDetails offer : baseOffers(product)) {
                    if (!isBaseOffer(offer)) continue;
                    for (ProductDetails.PricingPhase phase : offer.getPricingPhases().getPricingPhaseList()) {
                        if (phase.getRecurrenceMode() != ProductDetails.RecurrenceMode.INFINITE_RECURRING) continue;
                        offers.put(new JSObject()
                            .put("productId", product.getProductId())
                            .put("basePlanId", offer.getBasePlanId())
                            .put("displayPrice", phase.getFormattedPrice()));
                        break;
                    }
                }
            }
            call.resolve(new JSObject().put("products", offers));
        }));
    }

    @PluginMethod
    public void purchase(PluginCall call) {
        String id = call.getString("productId", "");
        String basePlan = call.getString("basePlanId", "");
        String account = call.getString("accountReference", "");
        JSObject replacement = call.getObject("replacement");
        String oldToken = replacement == null ? "" : replacement.optString("purchaseToken");
        String oldProduct = replacement == null ? "" : replacement.optString("productId");
        if (!PRODUCTS.contains(id) || !BASE_PLANS.contains(basePlan) || !account.matches("[a-f0-9]{64}")) {
            call.reject("play_billing_invalid_purchase");
            return;
        }
        if (replacement != null && (!PRODUCTS.contains(oldProduct) || !oldToken.matches("[a-zA-Z0-9_.~-]{1,2048}"))) {
            call.reject("play_billing_invalid_replacement");
            return;
        }
        withBilling(call, () -> {
            if (purchaseCall != null) {
                call.reject("play_billing_purchase_in_progress");
                return;
            }
            purchaseCall = call;
            pendingProduct = id;
            billing.queryProductDetailsAsync(queryProducts(Collections.singletonList(id)), (result, response) ->
                getActivity().runOnUiThread(() -> {
                    if (purchaseCall != call) return;
                    if (success(result)) {
                        for (ProductDetails product : response.getProductDetailsList()) {
                            for (ProductDetails.SubscriptionOfferDetails offer : baseOffers(product)) {
                                if (isBaseOffer(offer) && basePlan.equals(offer.getBasePlanId())) {
                                    launchWithCurrentSubscriptionCheck(call, product, offer, account, oldToken, oldProduct);
                                    return;
                                }
                            }
                        }
                    }
                    rejectPurchase("play_billing_product_unavailable");
                })
            );
        });
    }

    private void launchWithCurrentSubscriptionCheck(
        PluginCall call, ProductDetails product, ProductDetails.SubscriptionOfferDetails offer,
        String account, String oldToken, String oldProduct
    ) {
        QueryPurchasesParams query = QueryPurchasesParams.newBuilder()
            .setProductType(BillingClient.ProductType.SUBS).build();
        billing.queryPurchasesAsync(query, (result, purchases) -> getActivity().runOnUiThread(() -> {
            if (purchaseCall != call) return;
            if (!success(result)) {
                rejectPurchase("play_billing_subscription_check_failed");
                return;
            }
            boolean foundExpectedPurchase = false;
            for (Purchase purchase : purchases) {
                if (Collections.disjoint(purchase.getProducts(), PRODUCTS)) continue;
                if (foundExpectedPurchase || !oldToken.equals(purchase.getPurchaseToken()) ||
                    !purchase.getProducts().equals(Collections.singletonList(oldProduct)) ||
                    purchase.getPurchaseState() != Purchase.PurchaseState.PURCHASED ||
                    !purchase.isAcknowledged()) {
                    resolvePurchase(new JSObject().put("status", "already_subscribed"));
                    return;
                }
                foundExpectedPurchase = true;
            }
            if (!oldToken.isEmpty() && !foundExpectedPurchase) {
                resolvePurchase(new JSObject().put("status", "already_subscribed"));
                return;
            }
            launch(product, offer, account, oldToken, oldProduct);
        }));
    }

    private void launch(ProductDetails product, ProductDetails.SubscriptionOfferDetails offer,
                        String account, String oldToken, String oldProduct) {
        BillingFlowParams.ProductDetailsParams.Builder details = BillingFlowParams.ProductDetailsParams.newBuilder()
            .setProductDetails(product).setOfferToken(offer.getOfferToken());
        BillingFlowParams.Builder flow = BillingFlowParams.newBuilder().setObfuscatedAccountId(account);
        if (!oldToken.isEmpty()) {
            boolean sameProduct = product.getProductId().equals(oldProduct);
            int mode = sameProduct
                ? BillingFlowParams.ProductDetailsParams.SubscriptionProductReplacementParams.ReplacementMode.WITHOUT_PRORATION
                : BillingFlowParams.ProductDetailsParams.SubscriptionProductReplacementParams.ReplacementMode.WITH_TIME_PRORATION;
            details.setSubscriptionProductReplacementParams(
                BillingFlowParams.ProductDetailsParams.SubscriptionProductReplacementParams.newBuilder()
                    .setOldProductId(oldProduct).setReplacementMode(mode).build());
            flow.setSubscriptionUpdateParams(BillingFlowParams.SubscriptionUpdateParams.newBuilder()
                .setOldPurchaseToken(oldToken).build());
        }
        BillingResult result = billing.launchBillingFlow(getActivity(),
            flow.setProductDetailsParamsList(Collections.singletonList(details.build())).build());
        if (!success(result)) rejectPurchase("play_billing_launch_failed");
    }

    private void onPurchase(BillingResult result, List<Purchase> purchases) {
        if (purchaseCall == null) return;
        if (result.getResponseCode() == BillingClient.BillingResponseCode.USER_CANCELED) {
            resolvePurchase(new JSObject().put("status", "cancelled"));
            return;
        }
        if (success(result) && purchases != null) {
            for (Purchase purchase : purchases) {
                if (!purchase.getProducts().contains(pendingProduct)) continue;
                if (purchase.getPurchaseState() == Purchase.PurchaseState.PURCHASED) {
                    resolvePurchase(new JSObject().put("status", "purchased").put("purchaseToken", purchase.getPurchaseToken()));
                    return;
                }
                if (purchase.getPurchaseState() == Purchase.PurchaseState.PENDING) {
                    resolvePurchase(new JSObject().put("status", "pending"));
                    return;
                }
            }
        }
        rejectPurchase("play_billing_purchase_unconfirmed");
    }

    private PluginCall takePurchaseCall() {
        PluginCall call = purchaseCall;
        purchaseCall = null;
        pendingProduct = null;
        return call;
    }

    private void resolvePurchase(JSObject result) {
        PluginCall call = takePurchaseCall();
        if (call != null) call.resolve(result);
    }

    private void rejectPurchase(String error) {
        PluginCall call = takePurchaseCall();
        if (call != null) call.reject(error);
    }

    @PluginMethod
    public void getPurchases(PluginCall call) {
        withBilling(call, () -> billing.queryPurchasesAsync(QueryPurchasesParams.newBuilder()
            .setProductType(BillingClient.ProductType.SUBS).build(), (result, purchases) -> {
                if (!success(result)) {
                    call.reject("play_billing_restore_failed");
                    return;
                }
                JSArray tokens = new JSArray();
                for (Purchase purchase : purchases) {
                    if (purchase.getPurchaseState() == Purchase.PurchaseState.PURCHASED &&
                        !Collections.disjoint(purchase.getProducts(), PRODUCTS)) {
                        tokens.put(purchase.getPurchaseToken());
                    }
                }
                call.resolve(new JSObject().put("purchaseTokens", tokens));
            }
        ));
    }

    @Override
    protected void handleOnDestroy() {
        if (billing != null) billing.endConnection();
        rejectPurchase("play_billing_closed");
        completeConnection(false);
        super.handleOnDestroy();
    }
}
