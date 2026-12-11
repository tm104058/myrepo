(() => {
	/*const socket = io({
		withCredentials: true
	});*/
	const socket = io();

	window.chatSocket = socket;
	//const socket = window.chatSocket;
	const app = document.getElementById("chat-app");

	//const receiverId = app.dataset.selectedContactId;//'6af1783d74028514342be627';
	//app.dataset.selectedContactId;
	//const conversationId = app.dataset.conversationId;
//indivisual-contact active
	//const receiverId = document.getElementById("selectedContactId").textContent.trim();
	//const receiverId = contact.dataset.contact;
	//console.log('selected contact is, ', receiverId); // user1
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
	async function createCredentials() {
		const response = await fetch("/create-turn-credential", {
		//const response = await fetch("/api/calls/create-turn-credential", {
			method: "POST",
			credentials: "same-origin",
			headers: {
                "Accept": "application/json"
            }
		});
		console.log("ICE API Status:", response.status);
		//const responseText = await response.text();
		console.log("ICE API Response:", response);
		if (!response.ok) {
			throw new Error("Unable to create ICE credentials");
		}

		const data = await response.json();
		console.log('data-->', data);
	}
	async function loadIceServers() {

		const response = await fetch("/ice-servers", {///api/calls
			method: "GET",
			credentials: "same-origin",
			headers: {
                "Accept": "application/json"
            }
			
		});
		const data = await response.json();
		console.log("ICE API Status:", response.status);
		//const responseText = await response.text();
		//console.log("ICE API Response:", responseText);
		if (!response.ok) {
			throw new Error("Unable to load ICE servers");
		}
		if (!Array.isArray(data.iceServers) ||
			data.iceServers.length === 0) {
			throw new Error("No ICE servers available");
		}
		//const data = await response.json();

		iceServers = data.iceServers;
		console.log("ICE servers loaded:", iceServers);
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
	//alert('Clicked--');
	const receiverId = document.getElementById("selectedContactId").textContent.trim();
		try {
			console.log("2. Socket:", socket);
			console.log("3. Socket connected:", socket?.connected);
			if (!socket || !socket.connected) {
				throw new Error("Socket.IO is not connected");
			}
			console.log("4. Receiver ID:", receiverId);
			//console.log("5. Conversation ID:", conversationId);
			if (!receiverId){// || !) {
				throw new Error("Receiver ID is missing");
			}
			//if (!conversationId){// || !conversationId) {
			//	throw new Error("Conversation ID is missing");
			//}
			await createCredentials();
			if (!iceServers) {
				await loadIceServers();
			}
			console.log("6. ICE servers loaded");
			await getMicrophone();
			console.log("7. Microphone permission granted");
			console.log("Socket connected:", socket.connected);
console.log("Socket ID:", socket.id);
			const response = await new Promise(resolve => {
				if (!socket.connected) {
					reject(new Error("Socket is not connected"));
					return;
				}
				socket.emit("call:initiate", {
					receiverId,
					//conversationId
				}, (response) => {
					console.log("8. Server acknowledgment:", response);

					if (!response?.success) {
						console.error(
							"Call initiation failed:",
							response?.error
						);

						cleanupCall();
						alert(response?.error || "Call failed");
						return;
					}

					currentCallId = response.callId;

					console.log("9. Call ID:", currentCallId);

					showActiveCall("Calling...");
					resolve(response);
				});

			});

		} catch (error) {

			console.error('Outgoing call error:', error);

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
		console.log("Incoming Call Data:", incomingCallData);
		console.log("Current Call ID:", currentCallId);
	});

	// Accept incoming call
	$("acceptCallBtn").addEventListener("click", async () => {
	console.log('Clicked accept button');
	alert('accept button clicked');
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