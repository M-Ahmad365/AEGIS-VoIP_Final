import { Crypto, CryptoUtils } from './crypto.js';

// Multi-peer mesh network support
// Each peer maintains separate connections to all other peers

const hasModernInsertableStreams = typeof RTCRtpScriptTransform !== 'undefined';
const hasLegacyInsertableStreams = typeof RTCRtpSender !== 'undefined' && 
                                    typeof RTCRtpSender.prototype.createEncodedStreams !== 'undefined';
const supportsInsertableStreams = hasModernInsertableStreams || hasLegacyInsertableStreams;

// Configuration
const CONFIG = {
    iceServers: [
        // STUN servers for NAT traversal
        { urls: 'stun:stun.l.google.com:19302' },
        { urls: 'stun:stun.cloudflare.com:3478' },
        { urls: 'stun:stun.relay.metered.ca:80' },
        
        // Free TURN servers for relay when direct P2P fails
        // OpenRelay Project - https://www.metered.ca/tools/openrelay/
        {
            urls: 'turn:openrelay.metered.ca:80',
            username: 'openrelayproject',
            credential: 'openrelayproject'
        },
        {
            urls: 'turn:openrelay.metered.ca:443',
            username: 'openrelayproject',
            credential: 'openrelayproject'
        },
        {
            urls: 'turn:openrelay.metered.ca:443?transport=tcp',
            username: 'openrelayproject',
            credential: 'openrelayproject'
        },
        // Additional free TURN server
        {
            urls: 'turn:relay.metered.ca:80',
            username: 'e7d57f1a7a69c3f9f5a7e8c1',
            credential: 'qH+3xGLF6j8gQJ5M'
        },
        {
            urls: 'turn:relay.metered.ca:443',
            username: 'e7d57f1a7a69c3f9f5a7e8c1',
            credential: 'qH+3xGLF6j8gQJ5M'
        }
    ],
    iceTransportPolicy: 'all',
    bundlePolicy: 'max-bundle',
    rtcpMuxPolicy: 'require',
    mediaConstraints: {
        video: {
            width: { ideal: 1280 },
            height: { ideal: 720 },
            facingMode: 'user'
        },
        audio: {
            echoCancellation: true,
            noiseSuppression: true,
            autoGainControl: true
        }
    },
    iceGatheringTimeout: 5000,
    maxPeers: 4 // Maximum remote peers (total 5 participants including self)
};

// Generate unique peer ID
function generatePeerId() {
    return 'peer_' + Math.random().toString(36).substring(2, 10);
}

// Global state
const state = {
    myPeerId: generatePeerId(),
    localStream: null,
    peers: new Map(), // Map<peerId, PeerState>
    pendingOffers: [], // Offers waiting for answers
    isInCall: false
};

// Per-peer state structure
function createPeerState(peerId, isInitiator) {
    return {
        peerId: peerId,
        peerConnection: null,
    remoteStream: null,
        isInitiator: isInitiator,
    iceCandidates: [],
    iceGatheringComplete: false,
        encryptionWorker: null,
    crypto: {
        myKeys: null,
        theirEcdhPk: null,
        theirKyberPk: null,
        myEcdhPk: null,
        kyberCiphertext: null,
        masterSecret: null,
        isKeyExchangeComplete: false,
        sas: null,
        sasVerified: false
        },
        videoElement: null,
        connectionState: 'disconnected'
};
}

// DOM Elements
const elements = {
    localVideo: document.getElementById('localVideo'),
    videosGrid: document.getElementById('videos-grid'),
    localVideoContainer: document.getElementById('local-video-container'),
    
    createCallBtn: document.getElementById('createCallBtn'),
    joinCallBtn: document.getElementById('joinCallBtn'),
    addPeerBtn: document.getElementById('addPeerBtn'),
    hangupBtn: document.getElementById('hangupBtn'),
    toggleVideoBtn: document.getElementById('toggleVideoBtn'),
    toggleAudioBtn: document.getElementById('toggleAudioBtn'),
    
    securityIndicator: document.getElementById('security-indicator'),
    connectionState: document.getElementById('connection-state'),
    peerCount: document.getElementById('peer-count'),
    mediaControls: document.getElementById('media-controls'),
    
    // Create call modal
    offerModal: document.getElementById('offer-modal'),
    offerDisplay: document.getElementById('offer-display'),
    answerInput: document.getElementById('answer-input'),
    copyOfferBtn: document.getElementById('copy-offer-btn'),
    cancelOfferBtn: document.getElementById('cancel-offer-btn'),
    connectBtn: document.getElementById('connect-btn'),
    
    // Join call modal
    joinModal: document.getElementById('join-modal'),
    offerInput: document.getElementById('offer-input'),
    processOfferBtn: document.getElementById('process-offer-btn'),
    
    // Answer display modal
    answerModal: document.getElementById('answer-modal'),
    answerDisplay: document.getElementById('answer-display'),
    copyAnswerBtn: document.getElementById('copy-answer-btn'),
    answerDoneBtn: document.getElementById('answer-done-btn'),
    
    // Add peer modal (for adding more peers to existing call)
    addPeerModal: document.getElementById('add-peer-modal'),
    newOfferDisplay: document.getElementById('new-offer-display'),
    newAnswerInput: document.getElementById('new-answer-input'),
    copyNewOfferBtn: document.getElementById('copy-new-offer-btn'),
    cancelAddPeerBtn: document.getElementById('cancel-add-peer-btn'),
    connectNewPeerBtn: document.getElementById('connect-new-peer-btn'),
    
    // SAS verification modal
    sasModal: document.getElementById('sas-modal'),
    sasCode: document.getElementById('sas-code'),
    sasPeerName: document.getElementById('sas-peer-name'),
    sasAccept: document.getElementById('sas-accept'),
    sasReject: document.getElementById('sas-reject'),
    
    debugLog: document.getElementById('debug-log'),
    clearLogBtn: document.getElementById('clearLogBtn')
};

// Current SAS verification context
let currentSasPeerId = null;
let sasVerificationQueue = [];

// Logging
const Logger = {
    log(message, type = 'info') {
        const timestamp = new Date().toLocaleTimeString();
        console.log(`[${timestamp}] [${type.toUpperCase()}] ${message}`);
        
        if (elements.debugLog) {
            const entry = document.createElement('div');
            entry.className = 'log-entry';
            entry.innerHTML = `<span class="log-time">${timestamp}</span><span class="log-${type}">${message}</span>`;
            elements.debugLog.appendChild(entry);
            elements.debugLog.scrollTop = elements.debugLog.scrollHeight;
        }
    },
    info(msg) { this.log(msg, 'info'); },
    success(msg) { this.log(msg, 'success'); },
    warning(msg) { this.log(msg, 'warning'); },
    error(msg) { this.log(msg, 'error'); },
    crypto(msg) { this.log(`🔐 ${msg}`, 'info'); }
};

// UI helpers
function updateSecurityIndicator() {
    const indicator = elements.securityIndicator;
    const textSpan = indicator.querySelector('.indicator-text');
    
    indicator.classList.remove('disconnected', 'connecting', 'connected', 'unverified', 'verified', 'verified-e2ee');
    
    if (state.peers.size === 0) {
        indicator.classList.add('disconnected');
        textSpan.textContent = 'Disconnected';
        return;
    }
    
    let allVerified = true;
    let allE2EE = true;
    let anyConnected = false;
    let anyUnverified = false;
    
    for (const [, peer] of state.peers) {
        if (peer.connectionState === 'connected' || peer.connectionState === 'completed') {
            anyConnected = true;
            if (!peer.crypto.sasVerified) {
                allVerified = false;
                anyUnverified = true;
            }
            if (!peer.crypto.masterSecret) {
                allE2EE = false;
            }
        }
    }
    
    if (!anyConnected) {
        indicator.classList.add('connecting');
        textSpan.textContent = 'Connecting...';
    } else if (anyUnverified) {
        indicator.classList.add('unverified');
        textSpan.textContent = 'Unverified';
    } else if (allVerified && allE2EE) {
        indicator.classList.add('verified-e2ee');
        textSpan.textContent = 'Verified + E2EE 🔒';
    } else if (allVerified) {
        indicator.classList.add('verified');
        textSpan.textContent = 'Verified ✓';
    } else {
        indicator.classList.add('connected');
        textSpan.textContent = 'Connected';
    }
}

function updatePeerCount() {
    const connectedPeers = Array.from(state.peers.values()).filter(
        p => p.connectionState === 'connected' || p.connectionState === 'completed'
    ).length;
    
    elements.peerCount.textContent = `${connectedPeers + 1} participant${connectedPeers + 1 !== 1 ? 's' : ''}`;
}

function updateConnectionStateDisplay() {
    const total = state.peers.size;
    const connected = Array.from(state.peers.values()).filter(
        p => p.connectionState === 'connected' || p.connectionState === 'completed'
    ).length;
    
    if (total === 0) {
        elements.connectionState.textContent = 'Not Connected';
    } else if (connected === total) {
        elements.connectionState.textContent = `All ${total} peer${total !== 1 ? 's' : ''} connected`;
    } else {
        elements.connectionState.textContent = `${connected}/${total} peers connected`;
    }
}

function setButtonStates(phase) {
    switch (phase) {
        case 'initial':
            elements.createCallBtn.disabled = false;
            elements.joinCallBtn.disabled = false;
            elements.addPeerBtn.disabled = true;
            elements.addPeerBtn.classList.add('hidden');
            elements.hangupBtn.disabled = true;
            elements.mediaControls.classList.add('hidden');
            break;
        case 'calling':
            elements.createCallBtn.disabled = true;
            elements.joinCallBtn.disabled = true;
            elements.addPeerBtn.disabled = state.peers.size >= CONFIG.maxPeers;
            elements.addPeerBtn.classList.remove('hidden');
            elements.hangupBtn.disabled = false;
            break;
        case 'connected':
            elements.createCallBtn.disabled = true;
            elements.joinCallBtn.disabled = true;
            elements.addPeerBtn.disabled = state.peers.size >= CONFIG.maxPeers;
            elements.addPeerBtn.classList.remove('hidden');
            elements.hangupBtn.disabled = false;
            elements.mediaControls.classList.remove('hidden');
            break;
    }
}

function openModal(modal) { modal.showModal(); }
function closeModal(modal) { modal.close(); }

function closeAllModals() {
    const modals = [
        elements.offerModal, 
        elements.joinModal, 
        elements.answerModal, 
        elements.addPeerModal,
        elements.sasModal
    ];
    modals.forEach(modal => {
        if (modal && modal.open) modal.close();
    });
}

// Video grid management
function createRemoteVideoElement(peerId) {
    const container = document.createElement('figure');
    container.className = 'video-container remote-video-container';
    container.id = `video-container-${peerId}`;
    container.innerHTML = `
        <video id="remoteVideo-${peerId}" autoplay playsinline></video>
        <figcaption>
            <span class="video-label">Peer ${peerId.substring(5, 9)}</span>
            <span class="peer-status connecting">●</span>
        </figcaption>
        <div class="remote-placeholder">
            <span>Connecting...</span>
        </div>
    `;
    
    elements.videosGrid.appendChild(container);
    updateVideoGridLayout();
    
    return container.querySelector('video');
}

function removeRemoteVideoElement(peerId) {
    const container = document.getElementById(`video-container-${peerId}`);
    if (container) {
        container.remove();
        updateVideoGridLayout();
    }
}

function updateVideoGridLayout() {
    const totalVideos = state.peers.size + 1; // +1 for local
    const grid = elements.videosGrid;
    
    grid.classList.remove('grid-1', 'grid-2', 'grid-3', 'grid-4', 'grid-5');
    grid.classList.add(`grid-${Math.min(totalVideos, 5)}`);
}

function updatePeerVideoStatus(peerId, status) {
    const container = document.getElementById(`video-container-${peerId}`);
    if (!container) return;
    
    const statusDot = container.querySelector('.peer-status');
    const placeholder = container.querySelector('.remote-placeholder');
    
    statusDot.classList.remove('connecting', 'connected', 'verified', 'e2ee');
    
    switch (status) {
        case 'connecting':
            statusDot.classList.add('connecting');
            placeholder.classList.remove('hidden');
            break;
        case 'connected':
            statusDot.classList.add('connected');
            placeholder.classList.add('hidden');
            break;
        case 'verified':
            statusDot.classList.add('verified');
            placeholder.classList.add('hidden');
            break;
        case 'e2ee':
            statusDot.classList.add('e2ee');
            placeholder.classList.add('hidden');
            break;
    }
}

// Encryption worker management
function initializeEncryptionWorker(peerId) {
    if (!supportsInsertableStreams) {
        Logger.warning(`Insertable Streams not supported - double encryption unavailable for ${peerId}`);
        return null;
    }
    
    try {
        const worker = new Worker('/src/worker.js', { name: `AEGIS-E2EE-Worker-${peerId}` });
        Logger.success(`Encryption worker initialized for peer ${peerId.substring(5, 9)}`);
        return worker;
    } catch (error) {
        Logger.error(`Failed to initialize encryption worker: ${error.message}`);
        return null;
    }
}

async function activateDoubleEncryption(peerId) {
    const peerState = state.peers.get(peerId);
    if (!peerState || !peerState.peerConnection) {
        Logger.warning(`Cannot activate double encryption for ${peerId} - missing peer connection`);
        return false;
    }
    
    if (!peerState.encryptionWorker || !peerState.crypto.masterSecret) {
        Logger.warning(`Cannot activate double encryption for ${peerId} - missing worker or key`);
        return false;
    }
    
    if (!supportsInsertableStreams) {
        Logger.warning(`Double encryption not supported on this browser`);
        return false;
    }
    
    const pc = peerState.peerConnection;
    const worker = peerState.encryptionWorker;
    
    // First set the encryption key in the worker
    worker.postMessage({
        operation: 'setKey',
        masterSecret: peerState.crypto.masterSecret,
        enabled: true
    });
    
    // Setup sender transforms for video
    try {
        pc.getSenders().forEach(sender => {
            if (sender.track && sender.track.kind === 'video') {
                if (hasModernInsertableStreams) {
                    sender.transform = new RTCRtpScriptTransform(worker, { operation: 'encode' });
                    Logger.crypto(`Sender transform activated for ${peerId.substring(5, 9)}`);
                } else if (hasLegacyInsertableStreams) {
                    const streams = sender.createEncodedStreams();
                    worker.postMessage({
                        operation: 'encode',
                        readable: streams.readable,
                        writable: streams.writable
                    }, [streams.readable, streams.writable]);
                    Logger.crypto(`Sender transform activated for ${peerId.substring(5, 9)} (legacy)`);
                }
            }
        });
        
        // Setup receiver transforms for video
        pc.getReceivers().forEach(receiver => {
            if (receiver.track && receiver.track.kind === 'video') {
                if (hasModernInsertableStreams) {
                    receiver.transform = new RTCRtpScriptTransform(worker, { operation: 'decode' });
                    Logger.crypto(`Receiver transform activated for ${peerId.substring(5, 9)}`);
                } else if (hasLegacyInsertableStreams) {
                    const streams = receiver.createEncodedStreams();
                    worker.postMessage({
                        operation: 'decode',
                        readable: streams.readable,
                        writable: streams.writable
                    }, [streams.readable, streams.writable]);
                    Logger.crypto(`Receiver transform activated for ${peerId.substring(5, 9)} (legacy)`);
                }
            }
        });
    } catch (error) {
        Logger.error(`Failed to setup encryption transforms: ${error.message}`);
        return false;
    }
    
    Logger.success(`Double encryption ACTIVATED for peer ${peerId.substring(5, 9)}`);
    updatePeerVideoStatus(peerId, 'e2ee');
    return true;
}

function deactivateDoubleEncryption(peerId) {
    const peerState = state.peers.get(peerId);
    if (peerState && peerState.encryptionWorker) {
        peerState.encryptionWorker.postMessage({
            operation: 'setKey',
            masterSecret: null,
            enabled: false
        });
        peerState.encryptionWorker.terminate();
        peerState.encryptionWorker = null;
        Logger.info(`Double encryption deactivated for peer ${peerId.substring(5, 9)}`);
    }
}

// Media
async function initializeLocalMedia() {
    try {
        Logger.info('Requesting camera and microphone access...');
        state.localStream = await navigator.mediaDevices.getUserMedia(CONFIG.mediaConstraints);
        elements.localVideo.srcObject = state.localStream;
        Logger.success('Local media initialized');
        return true;
    } catch (error) {
        Logger.error(`Failed to access media: ${error.message}`);
        alert('Could not access camera/microphone.');
        return false;
    }
}

function stopLocalMedia() {
    if (state.localStream) {
        state.localStream.getTracks().forEach(track => track.stop());
        state.localStream = null;
        elements.localVideo.srcObject = null;
    }
}

// WebRTC - create peer connection for a specific peer
function createPeerConnection(peerId) {
    const peerState = state.peers.get(peerId);
    if (!peerState) return null;
    
    Logger.info(`Creating RTCPeerConnection for peer ${peerId.substring(5, 9)}...`);
    
    const config = {
        iceServers: CONFIG.iceServers,
        iceTransportPolicy: CONFIG.iceTransportPolicy,
        bundlePolicy: CONFIG.bundlePolicy,
        rtcpMuxPolicy: CONFIG.rtcpMuxPolicy,
        iceCandidatePoolSize: 10
    };
    
    if (hasLegacyInsertableStreams && !hasModernInsertableStreams) {
        config.encodedInsertableStreams = true;
    }
    
    const pc = new RTCPeerConnection(config);
    
    // Add local tracks
    if (state.localStream) {
        state.localStream.getTracks().forEach(track => {
            pc.addTrack(track, state.localStream);
        });
    }
    
    // Initialize encryption worker for this peer (will be configured after SAS verification)
    peerState.encryptionWorker = initializeEncryptionWorker(peerId);
    
    // Note: Sender/Receiver transforms are set up AFTER SAS verification
    // to ensure video works before encryption is enabled
    
    pc.onicecandidate = (event) => {
        if (event.candidate) {
            peerState.iceCandidates.push(event.candidate);
        } else {
            Logger.success(`ICE complete for ${peerId.substring(5, 9)} (${peerState.iceCandidates.length} candidates)`);
            peerState.iceGatheringComplete = true;
        }
    };
    
    pc.onicegatheringstatechange = () => {
        Logger.info(`ICE gathering for ${peerId.substring(5, 9)}: ${pc.iceGatheringState}`);
    };
    
    pc.oniceconnectionstatechange = () => {
        Logger.info(`ICE connection for ${peerId.substring(5, 9)}: ${pc.iceConnectionState}`);
        peerState.connectionState = pc.iceConnectionState;
        
        switch (pc.iceConnectionState) {
            case 'connected':
            case 'completed':
                if (!peerState.crypto.isKeyExchangeComplete) {
                    updatePeerVideoStatus(peerId, 'connected');
                }
                setButtonStates('connected');
                break;
            case 'disconnected':
                updatePeerVideoStatus(peerId, 'connecting');
                break;
            case 'failed':
                Logger.error(`ICE connection failed for ${peerId.substring(5, 9)}`);
                break;
            case 'closed':
                break;
        }
        
        updateSecurityIndicator();
        updatePeerCount();
        updateConnectionStateDisplay();
    };
    
    pc.onconnectionstatechange = () => {
        Logger.info(`Connection for ${peerId.substring(5, 9)}: ${pc.connectionState}`);
        if (pc.connectionState === 'failed') {
            removePeer(peerId);
        }
    };
    
    pc.ontrack = async (event) => {
        Logger.success(`Received remote ${event.track.kind} track from ${peerId.substring(5, 9)}`);
        
        // Create remote stream if it doesn't exist
        if (!peerState.remoteStream) {
            peerState.remoteStream = new MediaStream();
        }
        
        // Add the track to the stream
        peerState.remoteStream.addTrack(event.track);
        Logger.info(`Added ${event.track.kind} track to remote stream (total: ${peerState.remoteStream.getTracks().length})`);
        
        // Ensure video element has the stream assigned
        // This handles cases where video element might not be ready initially
        const assignStreamToVideo = () => {
            if (peerState.videoElement) {
                if (peerState.videoElement.srcObject !== peerState.remoteStream) {
                    peerState.videoElement.srcObject = peerState.remoteStream;
                    Logger.info(`Assigned remote stream to video element for ${peerId.substring(5, 9)}`);
                }
                
                // Try to play the video
                peerState.videoElement.play().catch(e => {
                    Logger.warning(`Auto-play blocked for ${peerId.substring(5, 9)}: ${e.message}`);
                });
            } else {
                // Video element not ready yet, try to find it
                const videoEl = document.getElementById(`remoteVideo-${peerId}`);
                if (videoEl) {
                    peerState.videoElement = videoEl;
                    videoEl.srcObject = peerState.remoteStream;
                    videoEl.play().catch(e => {
                        Logger.warning(`Auto-play blocked: ${e.message}`);
                    });
                    Logger.info(`Found and assigned video element for ${peerId.substring(5, 9)}`);
                }
            }
        };
        
        // Assign immediately and also with a small delay to handle timing issues
        assignStreamToVideo();
        setTimeout(assignStreamToVideo, 100);
        setTimeout(assignStreamToVideo, 500);
        
        // Hide placeholder
        const placeholder = document.querySelector(`#video-container-${peerId} .remote-placeholder`);
        if (placeholder) {
            placeholder.classList.add('hidden');
        }
        
        // Log track state
        event.track.onended = () => {
            Logger.warning(`Remote ${event.track.kind} track ended for ${peerId.substring(5, 9)}`);
        };
        
        event.track.onmute = () => {
            Logger.info(`Remote ${event.track.kind} track muted for ${peerId.substring(5, 9)}`);
        };
        
        event.track.onunmute = () => {
            Logger.info(`Remote ${event.track.kind} track unmuted for ${peerId.substring(5, 9)}`);
        };
        
        // Note: Encryption transforms are set up in activateDoubleEncryption() after SAS verification
    };
    
    peerState.peerConnection = pc;
    return pc;
}

// Signaling
function createSignalingToken(sdp, iceCandidates, cryptoData = null, fromPeerId, toPeerId = null) {
    const token = {
        sdp: sdp,
        ice: iceCandidates,
        timestamp: Date.now(),
        version: '4.0-mesh',
        fromPeerId: fromPeerId,
        toPeerId: toPeerId,
        crypto: cryptoData
    };
    return btoa(JSON.stringify(token));
}

function parseSignalingToken(tokenString) {
    try {
        const decoded = atob(tokenString.trim());
        const token = JSON.parse(decoded);
        if (!token.sdp || !token.ice) throw new Error('Invalid token structure');
        return token;
    } catch (error) {
        Logger.error(`Failed to parse token: ${error.message}`);
        throw new Error('Invalid signaling token.');
    }
}

function waitForIceGathering(peerId) {
    return new Promise((resolve) => {
        const peerState = state.peers.get(peerId);
        if (!peerState) {
            resolve();
            return;
        }
        
        const pc = peerState.peerConnection;
        const MIN_CANDIDATES = 2;
        const MIN_WAIT = 1500;
        const MAX_WAIT = 5000;
        
        const startTime = Date.now();
        
        const checkAndResolve = () => {
            const elapsed = Date.now() - startTime;
            const candidateCount = peerState.iceCandidates.length;
            
            if (candidateCount >= MIN_CANDIDATES && elapsed >= MIN_WAIT) {
                Logger.success(`ICE complete for ${peerId.substring(5, 9)}: ${candidateCount} candidates`);
                resolve();
            } else if (elapsed >= MAX_WAIT) {
                if (candidateCount === 0) {
                    Logger.error('No ICE candidates - check network/firewall');
                } else {
                    Logger.warning(`Only ${candidateCount} candidates after timeout`);
                }
                resolve();
            } else {
                setTimeout(checkAndResolve, 250);
            }
        };
        
        setTimeout(checkAndResolve, MIN_WAIT);
    });
}

// Create Call (Initiator) - creates first offer
async function createCall() {
    Logger.info('Starting Create Call...');
    state.isInCall = true;
    
    if (!state.localStream) {
        const success = await initializeLocalMedia();
        if (!success) {
            state.isInCall = false;
            return;
        }
    }
    
    // Generate new peer ID for this connection
    const remotePeerId = 'peer_' + Math.random().toString(36).substring(2, 10);
    
    // Create peer state
    const peerState = createPeerState(remotePeerId, true);
    state.peers.set(remotePeerId, peerState);
    
    // Create video element for remote peer
    peerState.videoElement = createRemoteVideoElement(remotePeerId);
    
    updateSecurityIndicator();
    setButtonStates('calling');
    
    try {
        Logger.crypto('Generating hybrid key pair...');
        peerState.crypto.myKeys = await Crypto.generateHybridKeyPair();
        
        createPeerConnection(remotePeerId);
        
        const offer = await peerState.peerConnection.createOffer({
            offerToReceiveAudio: true,
            offerToReceiveVideo: true
        });
        
        await peerState.peerConnection.setLocalDescription(offer);
        Logger.success('Local description set');
        
        await waitForIceGathering(remotePeerId);
        
        const cryptoData = {
            ecdhPublicKey: CryptoUtils.toBase64(peerState.crypto.myKeys.ecdh.publicKey),
            kyberPublicKey: CryptoUtils.toBase64(peerState.crypto.myKeys.kyber.publicKey)
        };
        
        const token = createSignalingToken(
            peerState.peerConnection.localDescription,
            peerState.iceCandidates,
            cryptoData,
            state.myPeerId,
            remotePeerId
        );
        
        // Store pending offer info
        state.pendingOffers.push({ peerId: remotePeerId, token: token });
        
        elements.offerDisplay.value = token;
        elements.answerInput.value = '';
        elements.offerDisplay.dataset.peerId = remotePeerId;
        openModal(elements.offerModal);
        
        Logger.success('Offer ready - share with remote peer');
        
    } catch (error) {
        Logger.error(`Create offer failed: ${error.message}`);
        removePeer(remotePeerId);
    }
}

// Process Answer (Initiator receives answer)
async function processAnswer() {
    const answerToken = elements.answerInput.value.trim();
    if (!answerToken) {
        alert('Please paste the Answer token');
        return;
    }
    
    const peerId = elements.offerDisplay.dataset.peerId;
    const peerState = state.peers.get(peerId);
    
    if (!peerState) {
        Logger.error('Peer state not found');
        return;
    }
    
    try {
        Logger.info(`Processing Answer from peer...`);
        const parsed = parseSignalingToken(answerToken);
        
        // Update the remote peer ID if provided
        if (parsed.fromPeerId && parsed.fromPeerId !== peerId) {
            // Re-key the peer with actual peer ID
            state.peers.delete(peerId);
            state.peers.set(parsed.fromPeerId, peerState);
            peerState.peerId = parsed.fromPeerId;
            
            // Update video container
            const container = document.getElementById(`video-container-${peerId}`);
            if (container) {
                container.id = `video-container-${parsed.fromPeerId}`;
                container.querySelector('.video-label').textContent = `Peer ${parsed.fromPeerId.substring(5, 9)}`;
            }
        }
        
        const answerDesc = new RTCSessionDescription(parsed.sdp);
        await peerState.peerConnection.setRemoteDescription(answerDesc);
        Logger.success('Remote description set');
        
        for (const candidate of parsed.ice) {
            try {
                await peerState.peerConnection.addIceCandidate(new RTCIceCandidate(candidate));
            } catch (e) {
                Logger.warning(`ICE candidate failed: ${e.message}`);
            }
        }
        
        // Complete key exchange
        if (parsed.crypto && peerState.crypto.myKeys) {
            Logger.crypto('Initiator key agreement...');
            
            const theirEcdhPk = CryptoUtils.fromBase64(parsed.crypto.ecdhPublicKey);
            const kyberCiphertext = CryptoUtils.fromBase64(parsed.crypto.kyberCiphertext);
            
            peerState.crypto.theirEcdhPk = theirEcdhPk;
            peerState.crypto.kyberCiphertext = kyberCiphertext;
            
            const keyAgreementResult = await Crypto.initiatorKeyAgreement(
                peerState.crypto.myKeys.ecdh.privateKey,
                peerState.crypto.myKeys.kyber.secretKey,
                theirEcdhPk,
                kyberCiphertext
            );
            
            peerState.crypto.masterSecret = await Crypto.deriveMasterSecret(
                keyAgreementResult.ecdhSecret,
                keyAgreementResult.kyberSecret
            );
            
            peerState.crypto.isKeyExchangeComplete = true;
            Logger.crypto('Master secret derived');
            
            peerState.crypto.sas = await Crypto.generateSAS(
                peerState.crypto.masterSecret,
                peerState.crypto.myKeys.ecdh.publicKey,
                theirEcdhPk,
                peerState.crypto.myKeys.kyber.publicKey,
                kyberCiphertext
            );
            
            Logger.crypto(`SAS for ${peerState.peerId.substring(5, 9)}: ${peerState.crypto.sas.base32} / ${peerState.crypto.sas.words}`);
            
            // Queue SAS verification
            sasVerificationQueue.push(peerState.peerId);
            processNextSASVerification();
        }
        
        closeModal(elements.offerModal);
        Logger.success('Connection process complete');
        
    } catch (error) {
        Logger.error(`Process answer failed: ${error.message}`);
        alert(error.message);
    }
}

// Join Call (Responder)
async function joinCall() {
    Logger.info('Starting Join Call...');
    state.isInCall = true;
    
    if (!state.localStream) {
        const success = await initializeLocalMedia();
        if (!success) {
            state.isInCall = false;
            return;
        }
    }
    
    elements.offerInput.value = '';
    openModal(elements.joinModal);
}

// Process Offer (Responder)
async function processOffer() {
    const offerToken = elements.offerInput.value.trim();
    if (!offerToken) {
        alert('Please paste the Offer token');
        return;
    }
    
    try {
        Logger.info('Processing Offer...');
        const parsed = parseSignalingToken(offerToken);
        
        // Use the initiator's peer ID from the token
        const remotePeerId = parsed.fromPeerId || ('peer_' + Math.random().toString(36).substring(2, 10));
        
        // Create peer state
        const peerState = createPeerState(remotePeerId, false);
        state.peers.set(remotePeerId, peerState);
        
        // Create video element
        peerState.videoElement = createRemoteVideoElement(remotePeerId);
        
        createPeerConnection(remotePeerId);
        updateSecurityIndicator();
        setButtonStates('calling');
        
        const offerDesc = new RTCSessionDescription(parsed.sdp);
        await peerState.peerConnection.setRemoteDescription(offerDesc);
        Logger.success('Remote description set');
        
        for (const candidate of parsed.ice) {
            try {
                await peerState.peerConnection.addIceCandidate(new RTCIceCandidate(candidate));
            } catch (e) {
                Logger.warning(`ICE candidate failed: ${e.message}`);
            }
        }
        
        let cryptoResponseData = null;
        
        if (parsed.crypto) {
            Logger.crypto('Responder key agreement...');
            
            const theirEcdhPk = CryptoUtils.fromBase64(parsed.crypto.ecdhPublicKey);
            const theirKyberPk = CryptoUtils.fromBase64(parsed.crypto.kyberPublicKey);
            
            const keyAgreementResult = await Crypto.responderKeyAgreement(theirEcdhPk, theirKyberPk);
            
            peerState.crypto.myEcdhPk = keyAgreementResult.myEcdhPublicKey;
            peerState.crypto.theirEcdhPk = theirEcdhPk;
            peerState.crypto.theirKyberPk = theirKyberPk;
            peerState.crypto.kyberCiphertext = keyAgreementResult.kyberCiphertext;
            
            peerState.crypto.masterSecret = await Crypto.deriveMasterSecret(
                keyAgreementResult.ecdhSecret,
                keyAgreementResult.kyberSecret
            );
            
            peerState.crypto.isKeyExchangeComplete = true;
            Logger.crypto('Master secret derived');
            
            peerState.crypto.sas = await Crypto.generateSAS(
                peerState.crypto.masterSecret,
                theirEcdhPk,
                keyAgreementResult.myEcdhPublicKey,
                theirKyberPk,
                keyAgreementResult.kyberCiphertext
            );
            
            Logger.crypto(`SAS for ${remotePeerId.substring(5, 9)}: ${peerState.crypto.sas.base32} / ${peerState.crypto.sas.words}`);
            
            // Queue SAS verification
            sasVerificationQueue.push(remotePeerId);
            
            cryptoResponseData = {
                ecdhPublicKey: CryptoUtils.toBase64(keyAgreementResult.myEcdhPublicKey),
                kyberCiphertext: CryptoUtils.toBase64(keyAgreementResult.kyberCiphertext)
            };
        }
        
        const answer = await peerState.peerConnection.createAnswer();
        await peerState.peerConnection.setLocalDescription(answer);
        Logger.success('Local description set');
        
        await waitForIceGathering(remotePeerId);
        
        const token = createSignalingToken(
            peerState.peerConnection.localDescription,
            peerState.iceCandidates,
            cryptoResponseData,
            state.myPeerId,
            remotePeerId
        );
        
        closeModal(elements.joinModal);
        elements.answerDisplay.value = token;
        elements.answerDisplay.dataset.peerId = remotePeerId;
        openModal(elements.answerModal);
        
        Logger.success('Answer ready - send back to caller');
        
        // Start SAS verification after user closes answer modal
        
    } catch (error) {
        Logger.error(`Process offer failed: ${error.message}`);
        alert(error.message);
    }
}

// Add additional peer to existing call
async function addPeer() {
    if (state.peers.size >= CONFIG.maxPeers) {
        alert(`Maximum ${CONFIG.maxPeers} remote peers allowed`);
        return;
    }
    
    Logger.info('Adding new peer to call...');
    
    // Generate new peer ID for this connection
    const remotePeerId = 'peer_' + Math.random().toString(36).substring(2, 10);
    
    // Create peer state
    const peerState = createPeerState(remotePeerId, true);
    state.peers.set(remotePeerId, peerState);
    
    // Create video element for remote peer
    peerState.videoElement = createRemoteVideoElement(remotePeerId);
    
    updateSecurityIndicator();
    updatePeerCount();
    
    try {
        Logger.crypto('Generating hybrid key pair for new peer...');
        peerState.crypto.myKeys = await Crypto.generateHybridKeyPair();
        
        createPeerConnection(remotePeerId);
        
        const offer = await peerState.peerConnection.createOffer({
            offerToReceiveAudio: true,
            offerToReceiveVideo: true
        });
        
        await peerState.peerConnection.setLocalDescription(offer);
        Logger.success('Local description set for new peer');
        
        await waitForIceGathering(remotePeerId);
        
        const cryptoData = {
            ecdhPublicKey: CryptoUtils.toBase64(peerState.crypto.myKeys.ecdh.publicKey),
            kyberPublicKey: CryptoUtils.toBase64(peerState.crypto.myKeys.kyber.publicKey)
        };
        
        const token = createSignalingToken(
            peerState.peerConnection.localDescription,
            peerState.iceCandidates,
            cryptoData,
            state.myPeerId,
            remotePeerId
        );
        
        elements.newOfferDisplay.value = token;
        elements.newAnswerInput.value = '';
        elements.newOfferDisplay.dataset.peerId = remotePeerId;
        openModal(elements.addPeerModal);
        
        Logger.success('New peer offer ready');
        
    } catch (error) {
        Logger.error(`Add peer failed: ${error.message}`);
        removePeer(remotePeerId);
    }
}

// Process answer for additional peer
async function processNewPeerAnswer() {
    const answerToken = elements.newAnswerInput.value.trim();
    if (!answerToken) {
        alert('Please paste the Answer token');
        return;
    }
    
    const peerId = elements.newOfferDisplay.dataset.peerId;
    const peerState = state.peers.get(peerId);
    
    if (!peerState) {
        Logger.error('Peer state not found');
        return;
    }
    
    try {
        Logger.info(`Processing Answer from new peer...`);
        const parsed = parseSignalingToken(answerToken);
        
        // Update peer ID if provided
        if (parsed.fromPeerId && parsed.fromPeerId !== peerId) {
            state.peers.delete(peerId);
            state.peers.set(parsed.fromPeerId, peerState);
            peerState.peerId = parsed.fromPeerId;
            
            const container = document.getElementById(`video-container-${peerId}`);
            if (container) {
                container.id = `video-container-${parsed.fromPeerId}`;
                container.querySelector('.video-label').textContent = `Peer ${parsed.fromPeerId.substring(5, 9)}`;
            }
        }
        
        const answerDesc = new RTCSessionDescription(parsed.sdp);
        await peerState.peerConnection.setRemoteDescription(answerDesc);
        Logger.success('Remote description set');
        
        for (const candidate of parsed.ice) {
            try {
                await peerState.peerConnection.addIceCandidate(new RTCIceCandidate(candidate));
            } catch (e) {
                Logger.warning(`ICE candidate failed: ${e.message}`);
            }
        }
        
        // Complete key exchange
        if (parsed.crypto && peerState.crypto.myKeys) {
            Logger.crypto('Key agreement for new peer...');
            
            const theirEcdhPk = CryptoUtils.fromBase64(parsed.crypto.ecdhPublicKey);
            const kyberCiphertext = CryptoUtils.fromBase64(parsed.crypto.kyberCiphertext);
            
            peerState.crypto.theirEcdhPk = theirEcdhPk;
            peerState.crypto.kyberCiphertext = kyberCiphertext;
            
            const keyAgreementResult = await Crypto.initiatorKeyAgreement(
                peerState.crypto.myKeys.ecdh.privateKey,
                peerState.crypto.myKeys.kyber.secretKey,
                theirEcdhPk,
                kyberCiphertext
            );
            
            peerState.crypto.masterSecret = await Crypto.deriveMasterSecret(
                keyAgreementResult.ecdhSecret,
                keyAgreementResult.kyberSecret
            );
            
            peerState.crypto.isKeyExchangeComplete = true;
            Logger.crypto('Master secret derived for new peer');
            
            peerState.crypto.sas = await Crypto.generateSAS(
                peerState.crypto.masterSecret,
                peerState.crypto.myKeys.ecdh.publicKey,
                theirEcdhPk,
                peerState.crypto.myKeys.kyber.publicKey,
                kyberCiphertext
            );
            
            Logger.crypto(`SAS for ${peerState.peerId.substring(5, 9)}: ${peerState.crypto.sas.base32} / ${peerState.crypto.sas.words}`);
            
            sasVerificationQueue.push(peerState.peerId);
            processNextSASVerification();
        }
        
        closeModal(elements.addPeerModal);
        updatePeerCount();
        Logger.success('New peer connected');
        
    } catch (error) {
        Logger.error(`Process new peer answer failed: ${error.message}`);
        alert(error.message);
    }
}

// Remove peer
function removePeer(peerId) {
    const peerState = state.peers.get(peerId);
    if (!peerState) return;
    
    Logger.info(`Removing peer ${peerId.substring(5, 9)}...`);
    
    deactivateDoubleEncryption(peerId);
    
    if (peerState.peerConnection) {
        peerState.peerConnection.close();
    }
    
    if (peerState.remoteStream) {
        peerState.remoteStream.getTracks().forEach(track => track.stop());
    }
    
    removeRemoteVideoElement(peerId);
    state.peers.delete(peerId);
    
    // Remove from SAS queue if pending
    sasVerificationQueue = sasVerificationQueue.filter(id => id !== peerId);
    
    updateSecurityIndicator();
    updatePeerCount();
    updateConnectionStateDisplay();
    
    if (state.peers.size === 0) {
    setButtonStates('initial');
        state.isInCall = false;
    }
}

// Hang Up - end all calls
function hangUp() {
    Logger.info('Hanging up all calls...');
    
    closeAllModals();
    
    // Remove all peers
    for (const [peerId] of state.peers) {
        removePeer(peerId);
    }
    
    stopLocalMedia();
    
    state.isInCall = false;
    state.pendingOffers = [];
    sasVerificationQueue = [];
    currentSasPeerId = null;
    
    updateSecurityIndicator();
    updatePeerCount();
    updateConnectionStateDisplay();
    setButtonStates('initial');
    
    Logger.success('All calls ended');
}

// Media Controls
function toggleVideo() {
    if (!state.localStream) return;
    const videoTrack = state.localStream.getVideoTracks()[0];
    if (videoTrack) {
        videoTrack.enabled = !videoTrack.enabled;
        elements.toggleVideoBtn.textContent = videoTrack.enabled ? '📹 Video On' : '📹 Video Off';
        elements.toggleVideoBtn.classList.toggle('muted', !videoTrack.enabled);
    }
}

function toggleAudio() {
    if (!state.localStream) return;
    const audioTrack = state.localStream.getAudioTracks()[0];
    if (audioTrack) {
        audioTrack.enabled = !audioTrack.enabled;
        elements.toggleAudioBtn.textContent = audioTrack.enabled ? '🎤 Mic On' : '🎤 Mic Off';
        elements.toggleAudioBtn.classList.toggle('muted', !audioTrack.enabled);
    }
}

// Clipboard
async function copyToClipboard(text, button) {
    try {
        await navigator.clipboard.writeText(text);
        const originalText = button.textContent;
        button.textContent = '✓ Copied!';
        button.classList.add('copy-success');
        setTimeout(() => {
            button.textContent = originalText;
            button.classList.remove('copy-success');
        }, 2000);
    } catch (error) {
        const textarea = button.previousElementSibling;
        if (textarea) {
            textarea.select();
            alert('Please copy manually (Ctrl+C)');
        }
    }
}

// SAS Verification Queue
function processNextSASVerification() {
    if (currentSasPeerId !== null || sasVerificationQueue.length === 0) {
        return;
    }
    
    const peerId = sasVerificationQueue.shift();
    const peerState = state.peers.get(peerId);
    
    if (!peerState || !peerState.crypto.sas) {
        processNextSASVerification();
        return;
    }
    
    currentSasPeerId = peerId;
    showSASVerification(peerId);
}

function showSASVerification(peerId) {
    const peerState = state.peers.get(peerId);
    if (!peerState || !peerState.crypto.sas) {
        Logger.error('No SAS available');
        return;
    }
    
    elements.sasPeerName.textContent = `Peer ${peerId.substring(5, 9)}`;
    elements.sasCode.innerHTML = `
        <div class="sas-base32">${peerState.crypto.sas.base32}</div>
        <div class="sas-words">${peerState.crypto.sas.words}</div>
    `;
    
    openModal(elements.sasModal);
}

async function acceptSAS() {
    if (!currentSasPeerId) return;
    
    const peerState = state.peers.get(currentSasPeerId);
    if (peerState) {
        peerState.crypto.sasVerified = true;
        Logger.success(`SAS accepted for peer ${currentSasPeerId.substring(5, 9)}`);
        
        const activated = await activateDoubleEncryption(currentSasPeerId);
        if (activated) {
            updatePeerVideoStatus(currentSasPeerId, 'e2ee');
        } else {
            updatePeerVideoStatus(currentSasPeerId, 'verified');
        }
    }
    
    closeModal(elements.sasModal);
    currentSasPeerId = null;
    updateSecurityIndicator();
    
    // Process next SAS in queue
    setTimeout(processNextSASVerification, 500);
}

function rejectSAS() {
    if (!currentSasPeerId) return;
    
    Logger.error(`SAS REJECTED for peer ${currentSasPeerId.substring(5, 9)} - possible MITM!`);
    
    closeModal(elements.sasModal);
    alert('⚠️ SECURITY WARNING ⚠️\n\nThe codes did not match!\nPossible MITM attack.\n\nDisconnecting from this peer.');
    
    removePeer(currentSasPeerId);
    currentSasPeerId = null;
    
    // Process next SAS in queue
    setTimeout(processNextSASVerification, 500);
}

// Event Listeners
function initializeEventListeners() {
    elements.createCallBtn.addEventListener('click', createCall);
    elements.joinCallBtn.addEventListener('click', joinCall);
    elements.addPeerBtn.addEventListener('click', addPeer);
    elements.hangupBtn.addEventListener('click', hangUp);
    
    elements.toggleVideoBtn.addEventListener('click', toggleVideo);
    elements.toggleAudioBtn.addEventListener('click', toggleAudio);
    
    // Create call modal
    elements.copyOfferBtn.addEventListener('click', () => {
        copyToClipboard(elements.offerDisplay.value, elements.copyOfferBtn);
    });
    elements.cancelOfferBtn.addEventListener('click', () => {
        const peerId = elements.offerDisplay.dataset.peerId;
        closeModal(elements.offerModal);
        if (peerId) removePeer(peerId);
        if (state.peers.size === 0) {
            state.isInCall = false;
            setButtonStates('initial');
        }
    });
    elements.connectBtn.addEventListener('click', processAnswer);
    
    // Join call modal
    elements.processOfferBtn.addEventListener('click', processOffer);
    
    // Answer modal
    elements.copyAnswerBtn.addEventListener('click', () => {
        copyToClipboard(elements.answerDisplay.value, elements.copyAnswerBtn);
    });
    elements.answerDoneBtn.addEventListener('click', () => {
        closeModal(elements.answerModal);
        // Trigger SAS verification
        setTimeout(processNextSASVerification, 500);
    });
    
    // Add peer modal
    if (elements.copyNewOfferBtn) {
        elements.copyNewOfferBtn.addEventListener('click', () => {
            copyToClipboard(elements.newOfferDisplay.value, elements.copyNewOfferBtn);
        });
    }
    if (elements.cancelAddPeerBtn) {
        elements.cancelAddPeerBtn.addEventListener('click', () => {
            const peerId = elements.newOfferDisplay.dataset.peerId;
            closeModal(elements.addPeerModal);
            if (peerId) removePeer(peerId);
        });
    }
    if (elements.connectNewPeerBtn) {
        elements.connectNewPeerBtn.addEventListener('click', processNewPeerAnswer);
    }
    
    // SAS modal
    elements.sasAccept.addEventListener('click', acceptSAS);
    elements.sasReject.addEventListener('click', rejectSAS);
    
    elements.clearLogBtn.addEventListener('click', () => {
        elements.debugLog.innerHTML = '';
    });
    
    document.querySelectorAll('[data-close-modal]').forEach(btn => {
        btn.addEventListener('click', (e) => {
            e.preventDefault();
            const modal = btn.closest('dialog');
            if (modal) closeModal(modal);
        });
    });
    
    document.querySelectorAll('dialog').forEach(dialog => {
        dialog.addEventListener('click', (e) => {
            if (e.target === dialog) closeModal(dialog);
        });
    });
    
    window.addEventListener('beforeunload', () => {
        if (state.isInCall) hangUp();
    });
}

// Initialize
async function initialize() {
    Logger.info('AEGIS-VoIP Multi-Peer Initializing...');
    
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        Logger.error('WebRTC not supported');
        alert('Your browser does not support WebRTC.');
        return;
    }
    
    if (!window.RTCPeerConnection) {
        Logger.error('RTCPeerConnection not available');
        alert('RTCPeerConnection not supported.');
        return;
    }
    
    Logger.success('WebRTC supported');
    
    if (navigator.userAgent.includes('Chrome') && !navigator.userAgent.includes('Edg')) {
        const isPC = !/Android|iPhone|iPad|iPod/i.test(navigator.userAgent);
        if (isPC) {
            Logger.warning('Chrome on PC may have issues - consider using Edge');
        }
    }
    
    try {
        await Crypto.initialize();
        Logger.success('Crypto libraries ready');
    } catch (error) {
        Logger.error(`Crypto init failed: ${error.message}`);
        alert('Failed to initialize crypto.');
        return;
    }
    
    if (hasModernInsertableStreams) {
        Logger.success('Double encryption: RTCRtpScriptTransform');
    } else if (hasLegacyInsertableStreams) {
        Logger.success('Double encryption: legacy API');
    } else {
        Logger.warning('Double encryption not available');
    }
    
    initializeEventListeners();
    setButtonStates('initial');
    updateSecurityIndicator();
    updatePeerCount();
    
    Logger.success(`AEGIS-VoIP Ready (My ID: ${state.myPeerId.substring(5, 9)})`);
    Logger.info(`Maximum peers: ${CONFIG.maxPeers} (${CONFIG.maxPeers + 1} total participants)`);
}

document.addEventListener('DOMContentLoaded', initialize);
