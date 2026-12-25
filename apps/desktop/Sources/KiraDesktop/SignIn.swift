import CryptoKit
import Foundation

/// One sign-in through the person's own browser (apps/app/DesktopSignIn.ts). The app makes a key pair
/// and opens a page of the workspace's with its public half. On a yes there, the browser comes back to
/// kira:// with the sign-in, sealed so that only this key opens it.
public struct SignIn: Sendable {
	public let address: Address
	public let state: String
	private let key: P256.KeyAgreement.PrivateKey

	public init(to address: Address) {
		self.init(
			to: address,
			state: base64url(Data((0..<24).map { _ in UInt8.random(in: .min ... .max) })),
			key: P256.KeyAgreement.PrivateKey())
	}

	init(to address: Address, state: String, key: P256.KeyAgreement.PrivateKey) {
		self.address = address
		self.state = state
		self.key = key
	}

	/// The scheme the browser comes back to.
	public static let scheme = "kira"

	/// The page to open in the browser.
	public var page: URL? {
		let mine = base64url(key.publicKey.x963Representation)
		return address.page("/api/desktop/sign-in?key=\(mine)&state=\(state)")
	}

	public enum Answer: Equatable, Sendable {
		case signedIn(token: String)
		case declined
		/// Not an answer to this question, or not one this app can open.
		case notOurs
	}

	public func answer(in back: URL) -> Answer {
		guard back.scheme?.lowercased() == SignIn.scheme, back.host()?.lowercased() == "signed-in",
			let said = URLComponents(url: back, resolvingAgainstBaseURL: false)?.queryItems,
			said.first(where: { $0.name == "state" })?.value == state
		else { return .notOurs }
		guard let sealed = said.first(where: { $0.name == "sealed" })?.value else { return .declined }
		return open(sealed).map(Answer.signedIn) ?? .notOurs
	}

	private func open(_ sealed: String) -> String? {
		// the browser's own key for this answer, then what AES-GCM calls the combined form
		guard let bytes = data(base64url: sealed), bytes.count > 65 + 12 + 16,
			let theirs = try? P256.KeyAgreement.PublicKey(x963Representation: bytes.prefix(65)),
			let agreed = try? key.sharedSecretFromKeyAgreement(with: theirs),
			let box = try? AES.GCM.SealedBox(combined: bytes.dropFirst(65))
		else { return nil }
		let secret = agreed.hkdfDerivedSymmetricKey(
			using: SHA256.self, salt: Data(state.utf8), sharedInfo: Data("kira desktop sign-in".utf8),
			outputByteCount: 32)
		let plain = try? AES.GCM.open(box, using: secret, authenticating: Data(address.origin.utf8))
		return plain.flatMap { String(data: $0, encoding: .utf8) }
	}
}

/// What a sign-in's token says of itself. It is only read, to know whose it is and how long it lasts:
/// whether it is good is the workspace's to say.
public struct TokenSays: Equatable, Sendable {
	public let email: String?
	public let ends: Date

	public init?(_ token: String) {
		struct Claims: Decodable {
			let email: String?
			let exp: Double
		}
		let parts = token.split(separator: ".", omittingEmptySubsequences: false)
		guard parts.count == 3, let body = data(base64url: String(parts[1])),
			let claims = try? JSONDecoder().decode(Claims.self, from: body)
		else { return nil }
		email = claims.email?.lowercased()
		ends = Date(timeIntervalSince1970: claims.exp)
	}
}

func base64url(_ data: Data) -> String {
	data.base64EncodedString().replacingOccurrences(of: "+", with: "-")
		.replacingOccurrences(of: "/", with: "_").replacingOccurrences(of: "=", with: "")
}

func data(base64url text: String) -> Data? {
	let plain = text.replacingOccurrences(of: "-", with: "+").replacingOccurrences(of: "_", with: "/")
	return Data(base64Encoded: plain + String(repeating: "=", count: (4 - plain.count % 4) % 4))
}
