// IMPORTANT: For testing on your own laptop, leave this as "http://localhost:3000"
// When we put it on the internet later, we will change this line!
const socket = io(); 

const joinScreen = document.getElementById('join-screen');
const videoChat = document.getElementById('video-chat');
const joinBtn = document.getElementById('join-btn');
const roomInput = document.getElementById('room-input');
const nameInput = document.getElementById('name-input');
const videoGrid = document.getElementById('video-grid');
const localVideo = document.getElementById('local-video');
const localNameDisplay = document.getElementById('local-name');
const chatSection = document.getElementById('chat-section');
const messagesDiv = document.getElementById('messages');
const messageInput = document.getElementById('message-input');
const sendBtn = document.getElementById('send-btn');
const chatToggleBtn = document.getElementById('chat-toggle-btn');
const closeChatBtn = document.getElementById('close-chat-btn');
const participantsSection = document.getElementById('participants-section');
const participantsList = document.getElementById('participants-list');
const participantsTitle = document.getElementById('participants-title');
const participantsToggleBtn = document.getElementById('participants-toggle-btn');
const closeParticipantsBtn = document.getElementById('close-participants-btn');
const muteBtn = document.getElementById('mute-btn');
const videoBtn = document.getElementById('video-btn');

let localStream;
let roomId;
let userName;
let peers = {};
let userNames = {};
let lastParticipantCount = 1;

const configuration = {
    iceServers: [{ urls: 'stun:stun.l.google.com:19302' }]
};

async function initLocalMedia() {
    try {
        // Low resolution to save computer power for 10 users
        localStream = await navigator.mediaDevices.getUserMedia({ 
            video: { width: 320, height: 240 }, 
            audio: true 
        });
        localVideo.srcObject = localStream;
    } catch (err) {
        alert("Please allow camera and microphone access in your browser!");
    }
}

function createPeerConnection(targetUserId) {
    const peer = new RTCPeerConnection(configuration);
    
    localStream.getTracks().forEach(track => {
        peer.addTrack(track, localStream);
    });

    peer.ontrack = (event) => {
        let videoContainer = document.getElementById(`container-${targetUserId}`);
        if (!videoContainer) {
            videoContainer = document.createElement('div');
            videoContainer.className = 'video-container';
            videoContainer.id = `container-${targetUserId}`;
            
            const remoteVideo = document.createElement('video');
            remoteVideo.id = `video-${targetUserId}`;
            remoteVideo.autoplay = true;
            remoteVideo.playsinline = true;
            
            const nameDisplay = document.createElement('div');
            nameDisplay.id = `name-${targetUserId}`;
            nameDisplay.className = 'video-name';
            nameDisplay.textContent = userNames[targetUserId] || 'User';
            
            videoContainer.appendChild(remoteVideo);
            videoContainer.appendChild(nameDisplay);
            videoGrid.appendChild(videoContainer);
        }
        const remoteVideo = document.getElementById(`video-${targetUserId}`);
        remoteVideo.srcObject = event.streams[0];
    };

    peer.onicecandidate = (event) => {
        if (event.candidate) {
            socket.emit('signal', {
                roomId: roomId,
                type: 'ice-candidate',
                target: targetUserId,
                payload: event.candidate
            });
        }
    };
    peers[targetUserId] = peer;
    return peer;
}

socket.on('user-connected', async (data) => {
    const userId = data.userId;
    const name = data.userName;
    
    userNames[userId] = name;
    
    const peer = createPeerConnection(userId);
    const offer = await peer.createOffer();
    await peer.setLocalDescription(offer);
    socket.emit('signal', { roomId: roomId, type: 'offer', target: userId, payload: offer });
});

socket.on('user-left', (userId) => {
    // Close the peer connection
    if (peers[userId]) {
        peers[userId].close();
        delete peers[userId];
    }
    // Remove the remote video container
    const videoContainer = document.getElementById(`container-${userId}`);
    if (videoContainer) {
        videoContainer.remove();
    }
    delete userNames[userId];
});

socket.on('signal', async (data) => {
    const { sender, type, payload } = data;
    if (data.target && data.target !== socket.id) return;

    let peer = peers[sender];
    if (!peer) peer = createPeerConnection(sender);

    if (type === 'offer') {
        await peer.setRemoteDescription(payload);
        const answer = await peer.createAnswer();
        await peer.setLocalDescription(answer);
        socket.emit('signal', { roomId: roomId, type: 'answer', target: sender, payload: answer });
    } else if (type === 'answer') {
        await peer.setRemoteDescription(payload);
    } else if (type === 'ice-candidate') {
        await peer.addIceCandidate(payload);
    }
});

// Participants panel
function renderParticipants(participants) {
    participantsList.innerHTML = '';

    participants.forEach((p) => {
        const item = document.createElement('li');
        item.className = 'participant';

        const avatar = document.createElement('div');
        avatar.className = 'participant-avatar';
        avatar.textContent = (p.name || '?').charAt(0).toUpperCase();

        const name = document.createElement('div');
        name.className = 'participant-name';
        name.textContent = p.id === socket.id ? p.name + ' (You)' : p.name;

        const status = document.createElement('div');
        status.className = 'participant-status';

        const mic = document.createElement('span');
        mic.textContent = p.micOn ? '🎤' : '🔇';
        mic.title = p.micOn ? 'Mic on' : 'Muted';
        if (!p.micOn) mic.className = 'off';

        const cam = document.createElement('span');
        cam.textContent = p.camOn ? '📷' : '🚫';
        cam.title = p.camOn ? 'Camera on' : 'Camera off';
        if (!p.camOn) cam.className = 'off';

        status.appendChild(mic);
        status.appendChild(cam);
        item.appendChild(avatar);
        item.appendChild(name);
        item.appendChild(status);
        participantsList.appendChild(item);
    });

    const label = 'Participants (' + participants.length + ')';
    participantsTitle.textContent = label;
    if (participantsSection.style.display === 'none') {
        participantsToggleBtn.textContent = label;
    } else {
        participantsToggleBtn.textContent = 'Hide ' + label;
    }
}

socket.on('participants-update', (participants) => {
    lastParticipantCount = participants.length;
    renderParticipants(participants);
});

function setParticipantsOpen(open) {
    participantsSection.style.display = open ? 'flex' : 'none';
    participantsToggleBtn.textContent =
        (open ? 'Hide ' : '') + 'Participants (' + lastParticipantCount + ')';
}

participantsToggleBtn.onclick = () => {
    setParticipantsOpen(participantsSection.style.display === 'none');
};

closeParticipantsBtn.onclick = () => setParticipantsOpen(false);

// Tell the server whether our mic / camera are on, so everyone's list stays up to date
function sendMediaState() {
    if (!localStream) return;
    const audioTrack = localStream.getAudioTracks()[0];
    const videoTrack = localStream.getVideoTracks()[0];
    socket.emit('media-state', {
        micOn: audioTrack ? audioTrack.enabled : false,
        camOn: videoTrack ? videoTrack.enabled : false
    });
}

// Chat functionality
socket.on('receive-message', (data) => {
    displayMessage(data.message, data.senderName, false);
});

function displayMessage(message, sender, isOwn) {
    const messageEl = document.createElement('div');
    messageEl.className = 'message ' + (isOwn ? 'own' : 'other');
    
    const senderEl = document.createElement('div');
    senderEl.className = 'message-sender';
    senderEl.textContent = sender;
    
    messageEl.appendChild(senderEl);
    
    const textEl = document.createElement('div');
    textEl.textContent = message;
    messageEl.appendChild(textEl);
    
    messagesDiv.appendChild(messageEl);
    messagesDiv.scrollTop = messagesDiv.scrollHeight;
}

sendBtn.onclick = () => {
    const message = messageInput.value.trim();
    if (message) {
        socket.emit('send-message', { 
            roomId: roomId, 
            message: message,
            senderName: userName
        });
        displayMessage(message, userName, true);
        messageInput.value = '';
    }
};

messageInput.addEventListener('keypress', (e) => {
    if (e.key === 'Enter') {
        sendBtn.click();
    }
});

chatToggleBtn.onclick = () => {
    if (chatSection.style.display === 'none') {
        chatSection.style.display = 'flex';
        chatToggleBtn.textContent = 'Close Chat';
    } else {
        chatSection.style.display = 'none';
        chatToggleBtn.textContent = 'Open Chat';
    }
};

closeChatBtn.onclick = () => {
    chatSection.style.display = 'none';
    chatToggleBtn.textContent = 'Open Chat';
};

muteBtn.onclick = () => {
    const audioTrack = localStream.getAudioTracks()[0];
    audioTrack.enabled = !audioTrack.enabled;
    muteBtn.innerText = audioTrack.enabled ? 'Mute Mic' : 'Unmute Mic';
    sendMediaState();
};

videoBtn.onclick = () => {
    const videoTrack = localStream.getVideoTracks()[0];
    videoTrack.enabled = !videoTrack.enabled;
    videoBtn.innerText = videoTrack.enabled ? 'Turn Off Camera' : 'Turn On Camera';
    sendMediaState();
};

document.getElementById('end-call-btn').onclick = () => {
    // Close all peer connections
    Object.values(peers).forEach(peer => peer.close());
    
    // Stop all media tracks
    if (localStream) {
        localStream.getTracks().forEach(track => track.stop());
    }
    
    // Remove all remote video elements
    const videoContainers = videoGrid.querySelectorAll('.video-container:not(#local-container)');
    videoContainers.forEach(container => container.remove());
    
    // Notify others in the room that you're leaving
    socket.emit('user-disconnected', roomId);
    
    // Forget everyone from this call so a new join starts clean
    // (we keep the socket listeners so the next join still works)
    peers = {};
    userNames = {};
    participantsList.innerHTML = '';
    
    // Reset and go back to join screen
    joinScreen.style.display = 'flex';
    videoChat.style.display = 'none';
    chatSection.style.display = 'none';
    participantsSection.style.display = 'none';
    chatToggleBtn.textContent = 'Open Chat';
    roomId = null;
    userName = null;
};

joinBtn.onclick = async () => {
    roomId = roomInput.value.trim();
    userName = nameInput.value.trim();
    
    if (!roomId) return alert("Enter a room code!");
    if (!userName) return alert("Enter your name!");
    
    await initLocalMedia();
    
    // Wrap local video in container (only the first time)
    if (!document.getElementById('local-container')) {
        const localContainer = document.createElement('div');
        localContainer.className = 'video-container';
        localContainer.id = 'local-container';
        localVideo.parentNode.insertBefore(localContainer, localVideo);
        localContainer.appendChild(localVideo);
    }
    localNameDisplay.textContent = userName;

    // Fresh call: mic and camera start on
    muteBtn.innerText = 'Mute Mic';
    videoBtn.innerText = 'Turn Off Camera';
    lastParticipantCount = 1;
    setParticipantsOpen(false);
    
    joinScreen.style.display = 'none';
    videoChat.style.display = 'block';
    messagesDiv.innerHTML = '';
    socket.emit('join-room', { roomId: roomId, userName: userName });
};