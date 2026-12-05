import Foundation
import XCTest

final class Capture: XCTestCase {
    let candidate = XCUIApplication(bundleIdentifier: "com.mesgaranties.app")

    private func stage(_ name: String) {
        print("MG_CAPTURE_STAGE=" + name)
        if let root = FileManager.default.urls(for: .documentDirectory, in: .userDomainMask).first {
            try? name.write(to: root.appendingPathComponent("capture-step"), atomically: true, encoding: .utf8)
        }
    }

    private func expected(_ element: XCUIElement, _ step: String) throws {
        stage(step)
        if !element.waitForExistence(timeout: 45) {
            throw NSError(domain: "Inventory", code: 1, userInfo: [NSLocalizedDescriptionKey: step])
        }
    }

    @MainActor
    func testInventory() throws {
        continueAfterFailure = false
        stage("start")
        XCUIDevice.shared.orientation = .portrait
        candidate.activate()
        try expected(candidate.webViews.firstMatch, "native-webview")
        // The release handles the review URL inside an already loaded web view.
        // Deliver it after XCTest has selected its device and language.
        if #available(iOS 16.4, *) {
            XCUIDevice.shared.system.open(URL(string: "com.mesgaranties.app.review://open")!)
        }
        let web = candidate
        func text(_ fragment: String) -> XCUIElement {
            web.descendants(matching: .any).matching(NSPredicate(format: "label CONTAINS[cd] %@", fragment)).firstMatch
        }
        try expected(text("compte de préproduction"), "staging-sign-in")
        stage("login-configuration")
        let fields = ProcessInfo.processInfo.environment
        guard let address = fields["DEMO_ADDRESS"], let pass = fields["DEMO_PASSWORD"] else {
            throw NSError(domain: "Missing login", code: 1)
        }
        let email = web.textFields.firstMatch
        let password = web.secureTextFields.firstMatch
        try expected(email, "email-field")
        try expected(password, "password-field")
        stage("enter-address")
        email.tap()
        email.typeText(address)
        stage("enter-password")
        password.tap()
        password.typeText(pass)
        let submit = web.buttons["Se connecter"].firstMatch
        try expected(submit, "submit-form")
        if submit.isHittable { submit.tap() } else { password.typeText("\n") }

        stage("authenticated-calendar")
        let calendar = text("Calendrier des garanties")
        if !calendar.waitForExistence(timeout: 35) {
            if text("Connexion impossible").exists { stage("sign-in-rejected") }
            if text("Service de connexion indisponible").exists { stage("auth-service-unavailable") }
            throw NSError(domain: "Inventory", code: 2)
        }
        defer {
            stage("sign-out")
            let header = web.buttons["Déconnexion"].firstMatch
            if header.exists && header.isHittable {
                header.tap()
            } else {
                let household = web.links["Foyer"].firstMatch
                if household.exists { household.tap() }
                let button = web.buttons["Se déconnecter"].firstMatch
                if button.waitForExistence(timeout: 8) { button.tap() }
            }
            let dialog = web.descendants(matching: .any)
                .matching(NSPredicate(format: "label CONTAINS[cd] %@", "Se déconnecter de Mes Garanties")).firstMatch
            if dialog.waitForExistence(timeout: 5) {
                let buttons = web.buttons.matching(NSPredicate(format: "label ==[cd] %@", "Se déconnecter"))
                let confirm = buttons.allElementsBoundByIndex.last(where: { $0.isHittable })
                confirm?.tap()
            }
            if web.secureTextFields.firstMatch.waitForExistence(timeout: 25) {
                stage("signed-out")
            } else {
                stage("sign-out-screen-unconfirmed")
            }
        }
        let inventory = web.links["Objets"].firstMatch
        try expected(inventory, "inventory-link")
        inventory.tap()
        try expected(text("Foyer de démonstration"), "demo-household")
        try expected(text("Casque audio"), "headphones")
        try expected(text("Lampe de bureau"), "desk-lamp")
        try expected(text("99,80"), "inventory-total")
        // The small delay lets image loading and the page transition settle.
        RunLoop.current.run(until: Date(timeIntervalSinceNow: 1))
        stage("save-inventory")
        let screen = XCUIScreen.main.screenshot()
        let attachment = XCTAttachment(data: screen.pngRepresentation, uniformTypeIdentifier: "public.png")
        attachment.name = "MG-Inventory-Only"
        attachment.lifetime = .keepAlways
        add(attachment)
        let documents = try FileManager.default.url(for: .documentDirectory, in: .userDomainMask,
                                                     appropriateFor: nil, create: true)
        try screen.pngRepresentation.write(to: documents.appendingPathComponent("inventaire-ipad.png"),
                                           options: .atomic)
        stage("inventory-written")
    }
}
