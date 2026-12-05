import Foundation
import XCTest

final class Capture: XCTestCase {
    let candidate = XCUIApplication(bundleIdentifier: "com.mesgaranties.app")

    private func expected(_ element: XCUIElement, _ step: String) throws {
        if !element.waitForExistence(timeout: 45) {
            throw NSError(domain: "Inventory", code: 1, userInfo: [NSLocalizedDescriptionKey: step])
        }
    }

    @MainActor
    func testInventory() throws {
        continueAfterFailure = false
        XCUIDevice.shared.orientation = .portrait
        candidate.activate()
        let web = candidate.webViews.firstMatch
        func text(_ fragment: String) -> XCUIElement {
            web.descendants(matching: .any).matching(NSPredicate(format: "label CONTAINS[cd] %@", fragment)).firstMatch
        }
        try expected(text("compte de préproduction"), "staging sign-in")
        let fields = ProcessInfo.processInfo.environment
        guard let address = fields["DEMO_ADDRESS"], let pass = fields["DEMO_PASSWORD"] else {
            throw NSError(domain: "Missing login", code: 1)
        }
        let email = web.textFields.firstMatch
        let password = web.secureTextFields.firstMatch
        try expected(email, "email field")
        try expected(password, "password field")
        email.tap()
        email.typeText(address)
        password.tap()
        password.typeText(pass)
        web.buttons["Se connecter"].firstMatch.tap()

        try expected(text("Calendrier des garanties"), "authenticated calendar")
        let logout = web.buttons["Déconnexion"].firstMatch
        // Attempt a normal sign-out even if a fixture or the PNG check fails.
        defer {
            if logout.exists {
                logout.tap()
                let confirm = web.buttons["Se déconnecter"].firstMatch
                if confirm.waitForExistence(timeout: 5) { confirm.tap() }
            }
            XCTAssertTrue(password.waitForExistence(timeout: 15), "Sign-out did not return to the sign-in form")
        }
        let inventory = web.links["Objets"].firstMatch
        try expected(inventory, "inventory link")
        inventory.tap()
        try expected(text("Foyer de démonstration"), "demo household")
        try expected(text("Casque audio"), "headphones")
        try expected(text("Lampe de bureau"), "desk lamp")
        try expected(text("99,80"), "inventory total")
        // The small delay lets image loading and the page transition settle.
        RunLoop.current.run(until: Date(timeIntervalSinceNow: 1))
        let documents = try FileManager.default.url(for: .documentDirectory, in: .userDomainMask,
                                                     appropriateFor: nil, create: true)
        try XCUIScreen.main.screenshot().pngRepresentation.write(
            to: documents.appendingPathComponent("inventaire-ipad.png"), options: .atomic)
    }
}
