🛡️ AEGIS-VoIP

Post-Quantum Secure Multi-Peer Voice & Video Communication System

AEGIS-VoIP is a browser-based, end-to-end encrypted voice and video communication system designed to remain secure even in a post-quantum threat model.
It combines modern WebRTC real-time communication with hybrid post-quantum cryptography, double-layer encryption, MITM detection, and a full-mesh multi-peer topology — all without relying on any trusted server.

This project was developed as an academic proof-of-concept for demonstrating how next-generation cryptography can be integrated into real-time communication systems.

⸻

✨ Key Highlights
	•	🔐 Quantum-Resistant Security using Hybrid Key Exchange (X25519 + Kyber-1024)
	•	🧠 Defense-in-Depth with Double Encryption (DTLS-SRTP + AES-256-GCM)
	•	🧩 Multi-Peer Full-Mesh Topology (3–5 participants)
	•	🛑 Man-in-the-Middle Detection via SAS (ZRTP-inspired)
	•	🌐 Pure Peer-to-Peer (No signaling server trusted with keys)
	•	⚡ Browser-Native (No plugins, no extensions)

⸻

🎯 Project Goals

The primary objectives of AEGIS-VoIP are:
	1.	Demonstrate post-quantum secure key establishment in WebRTC
	2.	Provide end-to-end encryption beyond WebRTC defaults
	3.	Enable secure multi-party communication without a central server
	4.	Prevent MITM attacks even during manual signaling
	5.	Serve as a research-oriented VoIP security reference implementation

⸻

🚀 Features

🔐 Security Features
	•	Hybrid Post-Quantum Key Exchange
	•	Classical: X25519 (ECDH)
	•	Post-Quantum: Kyber-1024 (NIST ML-KEM, Level-5)
	•	Combined using HKDF-SHA256 to derive a 256-bit master secret
	•	Double-Layer Encryption
	•	Layer 1: WebRTC built-in DTLS-SRTP
	•	Layer 2: Custom AES-256-GCM using WebRTC Insertable Streams
	•	Provides cryptographic redundancy against protocol downgrade attacks
	•	Perfect Forward Secrecy
	•	Each peer connection uses fresh ephemeral keys
	•	Compromise of one session does not affect others
	•	MITM Protection
	•	Short Authentication String (SAS) displayed per peer
	•	Users verbally verify SAS before accepting the call
	•	Per-Peer Isolation
	•	Each peer-to-peer link:
	•	Has independent keys
	•	Uses its own encryption worker
	•	Is cryptographically isolated from other peers

⸻

⚙️ Technical Features
	•	Full peer-to-peer WebRTC communication
	•	Multi-peer mesh networking (no SFU / MCU)
	•	Browser-based UI with dynamic video grid
	•	Works on desktop and mobile browsers
	•	No backend, database, or key server required

## 🔒 Security Architecture

```
┌─────────────────────────────────────────────────────────────────┐
│                    AEGIS-VoIP Security Stack                     │
├─────────────────────────────────────────────────────────────────┤
│                                                                 │
│  Multi-Peer Mesh Network:                                       │
│  ┌──────────────────────────────────────────────────────────┐  │
│  │ Full Mesh Topology - Each peer connects to all others    │  │
│  │ - 3 peers = 3 connections (A↔B, A↔C, B↔C)               │  │
│  │ - Independent key exchange per connection                │  │
│  │ - Per-peer encryption workers                            │  │
│  └──────────────────────────────────────────────────────────┘  │
│                                                                 │
│  Application Layer:                                              │
│  ┌──────────────────────────────────────────────────────────┐  │
│  │ AES-256-GCM Encryption (from PQC-derived key)            │  │
│  │ - Implemented via WebRTC Insertable Streams              │  │
│  │ - Frame-level encryption with VP8 header preservation    │  │
│  └──────────────────────────────────────────────────────────┘  │
│                                                                 │
│  Transport Layer:                                               │
│  ┌──────────────────────────────────────────────────────────┐  │
│  │ DTLS-SRTP (WebRTC built-in)                              │  │
│  │ - Standard WebRTC encryption                             │  │
│  │ - Provides first layer of protection                     │  │
│  └──────────────────────────────────────────────────────────┘  │
│                                                                 │
│  Key Agreement:                                                 │
│  ┌──────────────────────────────────────────────────────────┐  │
│  │ Hybrid PQC: X25519 + Kyber-1024                          │  │
│  │ - Quantum-resistant key exchange                         │  │
│  │ - 256-bit master secret derivation via HKDF              │  │
│  └──────────────────────────────────────────────────────────┘  │
│                                                                 │
└─────────────────────────────────────────────────────────────────┘
```

---

## 🛠️ How to Run

### Prerequisites
- Modern browser (Edge, Firefox, or Chrome)
- Node.js and npm
- Camera and microphone access

### Installation

```bash
# Clone and install
git clone <repository-url>
cd aegis-voip
npm install

# Start development server
npm run dev
```

Open `http://localhost:"PORT NUMBER"` in your browser.

### Cross-Device Testing

```bash
# Terminal 1: Start Vite
npm run dev

# Terminal 2: Create tunnel
ngrok http [port-number-from-npm-run-dev]
```

Use the generated `*.ngrok.*` URL on **all** devices.
Make sure that ngrok has been previously already configured, if not, then configure it first.

---

## 📞 Making a Secure Multi-Peer Call

### Two Peers (Basic Call)

1. **Initiator (Peer A):**
   - Open the application
   - Click **"Create Call"**
   - Copy the Offer token
   - Send it to Peer B (via any messenger)

2. **Responder (Peer B):**
   - Open the application (same URL)
   - Click **"Join Call"**
   - Paste the Offer token → Click **"Process Offer"**
   - Copy the Answer token
   - Send it back to Peer A

3. **Initiator (Peer A):**
   - Paste the Answer token
   - Click **"Connect"**

4. **Both Peers:**
   - Compare the 4-character SAS code verbally
   - If codes match, click **"Accept"**
   - ✅ Call is now quantum-secure with double encryption!

### Adding a Third Peer (3+ Participants)

For a full mesh with 3 participants, you need 3 connections total:

5. **Peer A adds Peer C:**
   - Click **"➕ Add Peer"**
   - Share the new Offer token with Peer C
   - Peer C clicks **"Join Call"** and follows steps 2-4
   - Verify SAS with Peer C

6. **Peer B adds Peer C:**
   - Click **"➕ Add Peer"**
   - Share the Offer token with Peer C
   - Peer C clicks **"Join Call"** and follows steps 2-4
   - Verify SAS with Peer C

Now all three peers are connected with quantum-secure encryption!

### Mesh Topology Diagram

```
    For 3 Participants:              For 4 Participants:
    
         A                               A ─────── B
        / \                              │ \     / │
       /   \                             │   \ /   │
      B ─── C                            │   / \   │
                                         │ /     \ │
    3 connections needed                 D ─────── C
                                        
                                        6 connections needed
```

---

## 🔐 Threat Model

### Protected Against
| Threat | Protection |
|--------|------------|
| Quantum Attacks | Hybrid PQC (X25519 + Kyber-1024) |
| Man-in-the-Middle | SAS verification for each peer connection |
| Passive Eavesdropping | Double encryption prevents wiretapping |
| Server Compromise | Manual signaling - no server has keys |
| DTLS Downgrade | Second encryption layer provides defense-in-depth |
| Compromised Peer | Each peer-to-peer link has independent keys |

### Out of Scope
- Endpoint compromise (malware on device)
- Browser/OS vulnerabilities
- Traffic analysis attacks
- Physical access to device

---

## 📊 Security Parameters

| Component | Specification |
|-----------|---------------|
| Classical Key Exchange | X25519 (128-bit security) |
| Post-Quantum KEM | Kyber-1024 (NIST Level 5) |
| Key Derivation | HKDF-SHA256 |
| Layer 1 Encryption | DTLS-SRTP (AES-128/256) |
| Layer 2 Encryption | AES-256-GCM |
| SAS Entropy | 20 bits (Base32) / 16 bits (PGP words) |
| Max Participants | 5 (configurable) |

---

## 🌐 Browser Compatibility

| Browser | Windows | macOS/Linux | Android | iOS |
|---------|---------|-------------|---------|-----|
| **Edge** | ✅ Recommended | ✅ | ✅ | ❌* |
| Firefox | ✅ | ✅ | ✅ | ❌* |
| Chrome | ⚠️ ICE issues** | ✅ | ✅ | ❌* |
| Safari | ⚠️ Limited | ⚠️ Limited | N/A | ❌* |

*iOS browsers use WebKit, which lacks Insertable Streams API  
**Some Windows systems block WebRTC in Chrome; use Edge instead

### Recommended Combinations
- **Windows + Android**: Edge (PC) + Chrome (Mobile)
- **Mac/Linux + Android**: Firefox/Chrome + Chrome (Mobile)

---

## 📚 Technical Stack

| Component | Technology |
|-----------|------------|
| Frontend | Vanilla JavaScript (ES6+) |
| Styling | Pico.css + Custom CSS |
| Build Tool | Vite |
| Classical Crypto | libsodium-wrappers (X25519) |
| Post-Quantum Crypto | kyber-crystals (Kyber-1024) |
| Symmetric Crypto | WebCrypto API (AES-GCM) |
| Real-time Comm | WebRTC APIs |
| Network Topology | Full Mesh P2P |

---

## 📁 Project Structure

```
aegis-voip/
├── index.html          # Main UI with multi-peer video grid
├── package.json        # Dependencies
├── vite.config.js      # Dev server config
├── src/
│   ├── app.js          # Multi-peer mesh networking logic
│   ├── crypto.js       # Hybrid PQC implementation
│   ├── worker.js       # Per-peer frame encryption worker
│   └── style.css       # Responsive video grid styling
└── papers/             # Research references
```

---

## 📅 Development Progress

- [x] Day 1: Foundational WebRTC Video Call
- [x] Day 2: Hybrid Post-Quantum Key Exchange (X25519 + Kyber)
- [x] Day 3: MITM Detection via SAS Verification
- [x] Day 4: Double-Layer Encryption & Polish
- [x] Day 5: Multi-Peer Mesh Network Support (3-5 participants)

---

## 🔧 Configuration

You can adjust the maximum number of peers in `src/app.js`:

```javascript
const CONFIG = {
    // ...
    maxPeers: 4 // Maximum remote peers (total 5 participants including self)
};
```

---

## 📚 References

This project implements concepts from academic research in post-quantum VoIP security:

- ZRTP Protocol (RFC 6189) - SAS verification
- NIST PQC Standardization - Kyber/ML-KEM
- WebRTC Insertable Streams - Frame-level encryption
- Hybrid PQC schemes - Defense-in-depth

See `/papers` directory for full literature review.

---

## ⚖️ License

MIT License - See LICENSE file for details.

---

## ⚠️ Disclaimer

This is a proof-of-concept implementation for academic purposes. Not intended for production use without proper security audit.

---

*AEGIS-VoIP - Information Security Semester Project*
