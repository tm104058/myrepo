(() => {
	/*const socket = io({
		withCredentials: true
	});*/
	const socket = window.chatSocket;
	const app = document.getElementById("chat-app");

	const receiverId = app.dataset.otherUserId;
	const conversationId = app.dataset.conversationId;

	const remoteAudio = document.getElementById("remoteAudio");

	const incomingCall = document.getElementById("incomingCall");
	const activeCall = document.getElementById("activeCall");

	const callStatus = document.getElementById("callStatus");
	const callTimer = document.getElementById("callTimer");

	let peerConnection = null;
	let localStream = null;

	let currentCallId = null;
	let incomingCallData = null;

	let pendingCandidates = [];

	let timerInterval = null;
	let callSeconds = 0;

	let isMuted = false;

	const $ = (id) => document.getElementById(id);

	// Metered credentials are obtained before starting a call.
	let iceServers = null;

	async function loadIceServers() {

		const response = await fetch("/api/calls/ice-servers", {
			credentials: "same-origin"
		});

		if (!response.ok) {
			throw new Error("Unable to load ICE servers");
		}

		const data = await response.json();

		iceServers = data.iceServers;
	}

	// Create WebRTC connection
	function createPeerConnection() {

		peerConnection = new RTCPeerConnection({
			iceServers,
			iceTransportPolicy: "all"
		});

		peerConnection.onicecandidate = (event) => {

			if (event.candidate && currentCallId) {

				socket.emit("call:ice-candidate", {
					callId: currentCallId,
					payload: event.candidate
				});
			}
		};

		peerConnection.ontrack = (event) => {

			remoteAudio.srcObject = event.streams[0];

			remoteAudio.play().catch(error => {
				console.warn("Audio playback requires user interaction", error);
			});
		};

		peerConnection.onconnectionstatechange = () => {

			const state = peerConnection.connectionState;

			console.log("WebRTC state:", state);

			if (state === "connected") {
				callStatus.textContent = "Connected";
				startTimer();
			}

			if (state === "failed") {
				callStatus.textContent = "Connection failed";
			}

			if (state === "disconnected") {
				callStatus.textContent = "Reconnecting...";
			}
		};

		peerConnection.oniceconnectionstatechange = () => {
			console.log(
				"ICE state:",
				peerConnection.iceConnectionState
			);
		};

		if (localStream) {
			localStream.getTracks().forEach(track => {
				peerConnection.addTrack(track, localStream);
			});
		}
	}

	// Microphone
	async function getMicrophone() {

		if (!navigator.mediaDevices?.getUserMedia) {
			throw new Error("Microphone access requires HTTPS or localhost");
		}

		localStream = await navigator.mediaDevices.getUserMedia({
			audio: {
				echoCancellation: true,
				noiseSuppression: true,
				autoGainControl: true
			},
			video: false
		});

		return localStream;
	}

	// Start outgoing call
	$("voiceCallBtn").addEventListener("click", async () => {
	alert('Clicked--');
		try {

			if (!iceServers) {
				await loadIceServers();
			}

			await getMicrophone();

			const response = await new Promise(resolve => {

				socket.emit("call:initiate", {
					receiverId,
					conversationId
				}, resolve);

			});

			if (!response?.success) {
				throw new Error(response?.error || "Call failed");
			}

			currentCallId = response.callId;

			showActiveCall("Calling...");

		} catch (error) {

			console.error(error);

			alert(error.message);

			cleanupCall();
		}
	});

	// Receiver gets incoming call
	socket.on("call:incoming", (data) => {

		incomingCallData = data;

		currentCallId = data.callId;

		$("incomingCallerName").textContent = "Incoming voice call";

		incomingCall.classList.remove("hidden");
	});

	// Accept incoming call
	$("acceptCallBtn").addEventListener("click", async () => {

		try {

			if (!incomingCallData) return;

			if (!iceServers) {
				await loadIceServers();
			}

			await getMicrophone();

			const response = await new Promise(resolve => {

				socket.emit("call:accept", {
					callId: currentCallId
				}, resolve);

			});

			if (!response?.success) {
				throw new Error(response?.error || "Unable to accept");
			}

			incomingCall.classList.add("hidden");

			showActiveCall("Connecting...");

			incomingCallData = null;

		} catch (error) {

			console.error(error);

			alert(error.message);

			socket.emit("call:reject", {
				callId: currentCallId
			});

			cleanupCall();
		}
	});

	// Reject incoming call
	$("rejectCallBtn").addEventListener("click", () => {

		if (currentCallId) {

			socket.emit("call:reject", {
				callId: currentCallId
			});
		}

		cleanupCall();
	});

	// Caller receives accepted notification
	socket.on("call:accepted", async ({ callId }) => {

		if (callId !== currentCallId) return;

		try {

			createPeerConnection();

			const offer = await peerConnection.createOffer();

			await peerConnection.setLocalDescription(offer);

			socket.emit("call:offer", {
				callId,
				payload: peerConnection.localDescription
			});

			callStatus.textContent = "Connecting...";

		} catch (error) {

			console.error("Offer error:", error);

			endCall();
		}
	});

	// Receiver receives offer
	socket.on("call:offer", async ({ callId, payload }) => {

		if (callId !== currentCallId) return;

		try {

			createPeerConnection();

			await peerConnection.setRemoteDescription(payload);

			await flushCandidates();

			const answer = await peerConnection.createAnswer();

			await peerConnection.setLocalDescription(answer);

			socket.emit("call:answer", {
				callId,
				payload: peerConnection.localDescription
			});

		} catch (error) {

			console.error("Answer error:", error);

			endCall();
		}
	});

	// Caller receives answer
	socket.on("call:answer", async ({ callId, payload }) => {

		if (callId !== currentCallId) return;

		try {

			await peerConnection.setRemoteDescription(payload);

			await flushCandidates();

		} catch (error) {

			console.error("Remote answer error:", error);

			endCall();
		}
	});

	// Receive ICE candidates
	socket.on("call:ice-candidate", async ({ callId, payload }) => {

		if (callId !== currentCallId) return;

		try {

			if (
				!peerConnection ||
				!peerConnection.remoteDescription
			) {
				pendingCandidates.push(payload);
				return;
			}

			await peerConnection.addIceCandidate(
				new RTCIceCandidate(payload)
			);

		} catch (error) {

			console.error("ICE candidate error:", error);
		}
	});

	// Process queued candidates
	async function flushCandidates() {

		if (!peerConnection?.remoteDescription) return;

		const candidates = [...pendingCandidates];

		pendingCandidates = [];

		for (const candidate of candidates) {

			await peerConnection.addIceCandidate(
				new RTCIceCandidate(candidate)
			);
		}
	}

	// Show active call
	function showActiveCall(status) {

		incomingCall.classList.add("hidden");
		activeCall.classList.remove("hidden");

		callStatus.textContent = status;
	}

	// Timer
	function startTimer() {

		if (timerInterval) return;

		callSeconds = 0;

		timerInterval = setInterval(() => {

			callSeconds++;

			const minutes = String(
				Math.floor(callSeconds / 60)
			).padStart(2, "0");

			const seconds = String(
				callSeconds % 60
			).padStart(2, "0");

			callTimer.textContent = `${minutes}:${seconds}`;

		}, 1000);
	}

	// Mute/unmute
	$("muteBtn").addEventListener("click", () => {

		if (!localStream) return;

		isMuted = !isMuted;

		localStream.getAudioTracks().forEach(track => {
			track.enabled = !isMuted;
		});

		$("muteBtn").textContent = isMuted
			? "Unmute"
			: "Mute";
	});

	// End call
	$("endCallBtn").addEventListener("click", endCall);

	function endCall() {

		if (currentCallId) {

			socket.emit("call:end", {
				callId: currentCallId
			});
		}

		cleanupCall();
	}

	// Remote party ends call
	socket.on("call:ended", ({ callId }) => {

		if (callId !== currentCallId) return;

		cleanupCall();

		alert("Call ended");
	});

	// Remote party rejects call
	socket.on("call:rejected", ({ callId }) => {

		if (callId !== currentCallId) return;

		cleanupCall();

		alert("Call rejected");
	});

	// Remote party disconnects or is unavailable
	socket.on("disconnect", () => {

		if (currentCallId) {
			callStatus.textContent = "Signaling disconnected";
		}
	});

	// Cleanup
	function cleanupCall() {

		if (timerInterval) {
			clearInterval(timerInterval);
			timerInterval = null;
		}

		if (peerConnection) {
			peerConnection.ontrack = null;
			peerConnection.onicecandidate = null;
			peerConnection.close();
			peerConnection = null;
		}

		if (localStream) {

			localStream.getTracks().forEach(track => {
				track.stop();
			});

			localStream = null;
		}

		remoteAudio.srcObject = null;

		incomingCall.classList.add("hidden");
		activeCall.classList.add("hidden");

		currentCallId = null;
		incomingCallData = null;

		pendingCandidates = [];

		callSeconds = 0;
		isMuted = false;

		callTimer.textContent = "00:00";
		$("muteBtn").textContent = "Mute";
	}
})();