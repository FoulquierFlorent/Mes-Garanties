import UIKit
import Capacitor
import AuthenticationServices
import StoreKit
import PDFKit
import Vision
import WebKit

// Registered in the app's existing source file so no signing/project settings change.
@objc(MesGarantiesViewController)
class MesGarantiesViewController: CAPBridgeViewController {
    override func capacitorDidLoad() {
        bridge?.registerPluginInstance(MesGarantiesOAuthPlugin())
        bridge?.registerPluginInstance(MesGarantiesReceiptPDFPlugin())
        bridge?.registerPluginInstance(MesGarantiesStoreKitPlugin())
    }
}

// Read embedded PDF text or recognize scanned pages locally.
@objc(MesGarantiesReceiptPDFPlugin)
class MesGarantiesReceiptPDFPlugin: CAPPlugin, CAPBridgedPlugin {
    let identifier = "MesGarantiesReceiptPDFPlugin"
    let jsName = "MesGarantiesReceiptPDF"
    let pluginMethods: [CAPPluginMethod] = [CAPPluginMethod(name: "readText", returnType: CAPPluginReturnPromise)]

    @objc func readText(_ call: CAPPluginCall) {
        guard let encoded = call.getString("base64"), encoded.count <= 14_000_000 else {
            call.reject("pdf_too_large"); return
        }
        DispatchQueue.global(qos: .userInitiated).async {
            guard let data = Data(base64Encoded: encoded), data.count <= 10_000_000,
                  let pdf = PDFDocument(data: data), !pdf.isLocked, pdf.pageCount > 0 else {
                DispatchQueue.main.async { call.reject("pdf_unreadable") }; return
            }
            guard pdf.pageCount <= 20 else {
                DispatchQueue.main.async { call.reject("pdf_too_many_pages") }; return
            }
            var pages: [String] = []
            var scannedPages = 0
            var incomplete = false
            for index in 0..<pdf.pageCount {
                autoreleasepool {
                    guard let page = pdf.page(at: index) else { incomplete = true; return }
                    let embedded = page.string?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
                    if embedded.count >= 40 {
                        pages.append(String(embedded.prefix(50_000)))
                    } else if scannedPages < 5 {
                        scannedPages += 1
                        if let recognized = Self.recognizePage(page), !recognized.isEmpty {
                            pages.append(recognized)
                        } else {
                            pages.append(embedded)
                            incomplete = true
                        }
                    } else {
                        pages.append(embedded)
                        incomplete = true
                    }
                }
            }
            let result = String(pages.joined(separator: "\n").prefix(150_000))
            DispatchQueue.main.async { call.resolve(["text": result, "incomplete": incomplete]) }
        }
    }
    private static func recognizePage(_ page: PDFPage) -> String? {
        let bounds = page.bounds(for: .mediaBox)
        guard bounds.width.isFinite, bounds.height.isFinite, bounds.width > 0, bounds.height > 0 else { return nil }
        let ratio = min(3.0, 2200.0 / max(bounds.width, bounds.height))
        let size = CGSize(width: max(1, bounds.width * ratio), height: max(1, bounds.height * ratio))
        let image = page.thumbnail(of: size, for: .mediaBox)
        guard let cgImage = image.cgImage else { return nil }
        let request = VNRecognizeTextRequest()
        request.recognitionLevel = .accurate
        request.recognitionLanguages = ["fr-FR", "en-US"]
        request.usesLanguageCorrection = true
        do {
            try VNImageRequestHandler(cgImage: cgImage, options: [:]).perform([request])
            return request.results?.compactMap { $0.topCandidates(1).first?.string }.joined(separator: "\n")
        } catch { return nil }
    }
}

@objc(MesGarantiesStoreKitPlugin)
class MesGarantiesStoreKitPlugin: CAPPlugin, CAPBridgedPlugin {
    let identifier = "MesGarantiesStoreKitPlugin"
    let jsName = "MesGarantiesStoreKit"
        let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "getProducts", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "purchase", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "getTransactions", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "restorePurchases", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "finishTransactions", returnType: CAPPluginReturnPromise),
    ]

    private static let productIDs = [
        "com.mesgaranties.app.solo.monthly",
        "com.mesgaranties.app.solo.yearly",
        "com.mesgaranties.app.famille.monthly",
        "com.mesgaranties.app.famille.yearly",
        "com.mesgaranties.app.titane.monthly",
        "com.mesgaranties.app.titane.yearly",
    ]

    @objc func getProducts(_ call: CAPPluginCall) {
        guard #available(iOS 15.0, *) else {
            call.reject("storekit_unavailable")
            return
        }

        Task { @MainActor in
            do {
                let products = try await Product.products(for: Self.productIDs)
                let subscriptions: [[String: String]] = products.compactMap { product in
                    guard product.type == .autoRenewable else { return nil }
                    return [
                        "id": product.id,
                        "displayName": product.displayName,
                        "description": product.description,
                        "displayPrice": product.displayPrice,
                    ]
                }
                call.resolve(["products": subscriptions])
            } catch {
                call.reject("storekit_products_unavailable")
            }
        }
    }

    @objc func purchase(_ call: CAPPluginCall) {
        guard #available(iOS 15.0, *) else {
            call.reject("storekit_unavailable")
            return
        }
        guard let productID = call.getString("productId"), Self.productIDs.contains(productID),
              let accountToken = call.getString("appAccountToken").flatMap({ UUID(uuidString: $0) }) else {
            call.reject("storekit_invalid_purchase")
            return
        }

        Task { @MainActor in
            do {
                let products = try await Product.products(for: [productID])
                guard let product = products.first, product.type == .autoRenewable else {
                    call.reject("storekit_product_unavailable")
                    return
                }
                switch try await product.purchase(options: [.appAccountToken(accountToken)]) {
                case .success(.verified(let transaction)):
                    // Finish only after the backend has durably granted access.
                    call.resolve(["status": "verified", "originalTransactionId": String(transaction.originalID)])
                case .success(.unverified):
                    call.reject("storekit_unverified_transaction")
                case .pending:
                    call.resolve(["status": "pending"])
                case .userCancelled:
                    call.resolve(["status": "cancelled"])
                @unknown default:
                    call.reject("storekit_unknown_result")
                }
            } catch {
                call.reject("storekit_purchase_failed")
            }
        }
    }

    @objc func getTransactions(_ call: CAPPluginCall) {
        readTransactions(call, sync: false)
    }

    @objc func restorePurchases(_ call: CAPPluginCall) {
        readTransactions(call, sync: true)
    }

    @objc func finishTransactions(_ call: CAPPluginCall) {
        guard #available(iOS 15.0, *) else {
            call.reject("storekit_unavailable")
            return
        }
        guard let originalIDText = call.getString("originalTransactionId"),
              let originalID = UInt64(originalIDText) else {
            call.reject("storekit_invalid_transaction")
            return
        }

        Task { @MainActor in
            for await result in Transaction.unfinished {
                guard case .verified(let transaction) = result,
                      transaction.originalID == originalID,
                      Self.productIDs.contains(transaction.productID) else { continue }
                await transaction.finish()
            }
            call.resolve()
        }
    }

    private func readTransactions(_ call: CAPPluginCall, sync: Bool) {
        guard #available(iOS 15.0, *) else {
            call.reject("storekit_unavailable")
            return
        }

        Task { @MainActor in
            do {
                if sync {
                    try await AppStore.sync()
                }
                var transactionIDs = Set<String>()
                for await result in Transaction.currentEntitlements {
                    guard case .verified(let transaction) = result,
                          Self.productIDs.contains(transaction.productID) else { continue }
                    transactionIDs.insert(String(transaction.originalID))
                }
                for await result in Transaction.unfinished {
                    guard case .verified(let transaction) = result,
                          Self.productIDs.contains(transaction.productID) else { continue }
                    transactionIDs.insert(String(transaction.originalID))
                }
                if sync {
                    // Expired or revoked subscriptions can be absent from currentEntitlements.
                    // The server verifies each ID and only settles matching reservations.
                    for productID in Self.productIDs {
                        guard case .verified(let transaction)? = await Transaction.latest(for: productID) else { continue }
                        transactionIDs.insert(String(transaction.originalID))
                    }
                }
                call.resolve(["originalTransactionIds": transactionIDs.sorted()])
            } catch {
                call.reject("storekit_restore_failed")
            }
        }
    }
}

@objc(MesGarantiesOAuthPlugin)
class MesGarantiesOAuthPlugin: CAPPlugin, CAPBridgedPlugin, ASWebAuthenticationPresentationContextProviding {
    let identifier = "MesGarantiesOAuthPlugin"
    let jsName = "MesGarantiesOAuth"
    let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "authenticate", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "authenticateStaging", returnType: CAPPluginReturnPromise),
    ]
    private var authSession: ASWebAuthenticationSession?
    private var pendingCall: CAPPluginCall?
    private var timeout: DispatchWorkItem?

    @objc func authenticate(_ call: CAPPluginCall) {
        startAuthentication(call, staging: false)
    }

    @objc func authenticateStaging(_ call: CAPPluginCall) {
        startAuthentication(call, staging: true)
    }

    private func startAuthentication(_ call: CAPPluginCall, staging: Bool) {
        DispatchQueue.main.async {
            guard self.pendingCall == nil else { call.reject("oauth_busy"); return }
            guard let rawURL = call.getString("url"), let url = URL(string: rawURL),
                  let parts = URLComponents(url: url, resolvingAgainstBaseURL: false),
                  url.scheme == "https", url.user == nil, url.password == nil,
                  url.port == nil, url.fragment == nil, let items = parts.queryItems,
                  self.bridge?.viewController?.view.window != nil else {
                call.reject("invalid_oauth_request"); return
            }
            if staging {
                // Separate Supabase PKCE flow. Never allow an arbitrary provider host or redirect.
                guard let webURL = self.bridge?.webView?.url,
                      webURL.scheme == "https", webURL.host == "mes-garanties-staging.foulquier-f.workers.dev",
                      webURL.port == nil, webURL.user == nil, webURL.password == nil,
                      url.host == "suavbysbjsrfjwwolrnt.supabase.co", url.path == "/auth/v1/authorize",
                      items.count == 4, Set(items.map { $0.name }) == Set(["provider", "redirect_to", "code_challenge", "code_challenge_method"]),
                      let provider = items.first(where: { $0.name == "provider" })?.value,
                      ["apple", "google"].contains(provider),
                      items.first(where: { $0.name == "redirect_to" })?.value == "com.mesgaranties.app://oauth-callback",
                      items.first(where: { $0.name == "code_challenge_method" })?.value?.lowercased() == "s256",
                      let challenge = items.first(where: { $0.name == "code_challenge" })?.value,
                      challenge.range(of: "^[A-Za-z0-9_-]{43}$", options: .regularExpression) != nil else {
                    call.reject("invalid_staging_oauth_request"); return
                }
            } else {
                guard ["mesgaranties.com", "www.mesgaranties.com"].contains(url.host ?? ""),
                      url.path == "/~oauth/initiate", items.count == 3,
                      let state = items.first(where: { $0.name == "state" })?.value,
                      state.range(of: "^[a-f0-9]{64}$", options: .regularExpression) != nil,
                      let provider = items.first(where: { $0.name == "provider" })?.value,
                      ["apple", "google", "lovable"].contains(provider),
                      items.first(where: { $0.name == "redirect_uri" })?.value == "https://\(url.host ?? "")/native-oauth-callback.html" else {
                    call.reject("invalid_oauth_request"); return
                }
            }
            self.pendingCall = call
            let session = ASWebAuthenticationSession(url: url, callbackURLScheme: "com.mesgaranties.app") { callback, error in
                DispatchQueue.main.async {
                    guard let pending = self.pendingCall else { return }
                    self.timeout?.cancel()
                    self.timeout = nil
                    self.pendingCall = nil
                    self.authSession = nil
                    if let error = error as? ASWebAuthenticationSessionError, error.code == .canceledLogin {
                        pending.resolve(["cancelled": true]); return
                    }
                    guard error == nil, let callback = callback,
                          callback.scheme == "com.mesgaranties.app", callback.host == "oauth-callback",
                          callback.path.isEmpty, callback.user == nil,
                          callback.password == nil, callback.port == nil else {
                        pending.reject("oauth_failed"); return
                    }
                    if staging {
                        guard callback.fragment == nil,
                              let callbackItems = URLComponents(url: callback, resolvingAgainstBaseURL: false)?.queryItems,
                              callbackItems.count == 1, callbackItems.first?.name == "code",
                              let code = callbackItems.first?.value,
                              code.range(of: "^[A-Za-z0-9._~-]{1,2048}$", options: .regularExpression) != nil else {
                            pending.reject("invalid_staging_oauth_callback"); return
                        }
                    } else {
                        guard callback.query == nil else { pending.reject("oauth_failed"); return }
                    }
                    pending.resolve(["url": callback.absoluteString])
                }
            }
            session.presentationContextProvider = self
            self.authSession = session
            guard session.start() else {
                self.pendingCall = nil; self.authSession = nil
                call.reject("oauth_start_failed"); return
            }
            let timeout = DispatchWorkItem { [weak self] in
                guard let self = self, let pending = self.pendingCall else { return }
                self.pendingCall = nil
                self.authSession?.cancel()
                self.authSession = nil
                self.timeout = nil
                pending.reject("oauth_timeout")
            }
            self.timeout = timeout
            DispatchQueue.main.asyncAfter(deadline: .now() + 300, execute: timeout)
        }
    }

    func presentationAnchor(for session: ASWebAuthenticationSession) -> ASPresentationAnchor {
        return bridge?.viewController?.view.window ?? ASPresentationAnchor()
    }
}

@UIApplicationMain
class AppDelegate: UIResponder, UIApplicationDelegate {

    var window: UIWindow?

    func application(_ application: UIApplication, didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]?) -> Bool {
        // Override point for customization after application launch.
        return true
    }

    func applicationWillResignActive(_ application: UIApplication) {
        // Sent when the application is about to move from active to inactive state. This can occur for certain types of temporary interruptions (such as an incoming phone call or SMS message) or when the user quits the application and it begins the transition to the background state.
        // Use this method to pause ongoing tasks, disable timers, and invalidate graphics rendering callbacks. Games should use this method to pause the game.
    }

    func applicationDidEnterBackground(_ application: UIApplication) {
        // Use this method to release shared resources, save user data, invalidate timers, and store enough application state information to restore your application to its current state in case it is terminated later.
        // If your application supports background execution, this method is called instead of applicationWillTerminate: when the user quits.
    }

    func applicationWillEnterForeground(_ application: UIApplication) {
        // Called as part of the transition from the background to the active state; here you can undo many of the changes made on entering the background.
    }

    func applicationDidBecomeActive(_ application: UIApplication) {
        // Restart any tasks that were paused (or not yet started) while the application was inactive. If the application was previously in the background, optionally refresh the user interface.
    }

    func applicationWillTerminate(_ application: UIApplication) {
        // Called when the application is about to terminate. Save data if appropriate. See also applicationDidEnterBackground:.
    }

    func application(_ app: UIApplication, open url: URL, options: [UIApplication.OpenURLOptionsKey: Any] = [:]) -> Bool {
        // Called when the app was launched with a url. Feel free to add additional processing here,
        // but if you want the App API to support tracking app url opens, make sure to keep this call
        if url.absoluteString == "com.mesgaranties.app.review://open",
           Bundle.main.object(forInfoDictionaryKey: "MGAppReviewEnabled") as? Bool == true,
           let reviewURL = URL(string: "https://mes-garanties-staging.foulquier-f.workers.dev/auth") {
            DispatchQueue.main.async { [weak self] in
                guard let controller = self?.window?.rootViewController as? MesGarantiesViewController else { return }
                controller.loadViewIfNeeded()
                _ = controller.webView?.load(URLRequest(url: reviewURL))
            }
            return true
        }
        return ApplicationDelegateProxy.shared.application(app, open: url, options: options)
    }

    func application(_ application: UIApplication, continue userActivity: NSUserActivity, restorationHandler: @escaping ([UIUserActivityRestoring]?) -> Void) -> Bool {
        // Called when the app was launched with an activity, including Universal Links.
        // Feel free to add additional processing here, but if you want the App API to support
        // tracking app url opens, make sure to keep this call
        return ApplicationDelegateProxy.shared.application(application, continue: userActivity, restorationHandler: restorationHandler)
    }

}
