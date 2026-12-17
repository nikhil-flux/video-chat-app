const express = require('express');
const app = express();
const http = require('http').createServer(app);
const io = require('socket.io')(http, { cors: { origin: "*" } });

// Tell the server to show files from this folder
app.use(express.static(__dirname));

// Force the server to show index.html when someone visits
app.get('/', (req, res) => {
    res.sendFile(__dirname + '/index.html');
});

// Track which room each socket is in
const userRooms = {};

// Track who is in each room, plus their mic / camera state:
// rooms = { roomId: { socketId: { name, micOn, camOn } } }
const rooms = {};

function cleanText(value, maxLength) {
    return String(value || '').trim().slice(0, maxLength);
}

// Send the full participants list to everyone in the room (including the sender)
function broadcastParticipants(roomId) {
    const room = rooms[roomId] || {};
    const participants = Object.entries(room).map(([id, user]) => ({
        id: id,
        name: user.name,
        micOn: user.micOn,
        camOn: user.camOn
    }));
    io.to(roomId).emit('participants-update', participants);
}

// Remove a socket from its room and tell the others
function leaveCurrentRoom(socket) {
    const roomId = userRooms[socket.id];
    if (!roomId) return;

    socket.to(roomId).emit('user-left', socket.id);
    socket.leave(roomId);
    delete userRooms[socket.id];

    if (rooms[roomId]) {
        delete rooms[roomId][socket.id];
        if (Object.keys(rooms[roomId]).length === 0) {
            delete rooms[roomId];
        } else {
            broadcastParticipants(roomId);
        }
    }
}

io.on('connection', (socket) => {
    console.log('A user connected:', socket.id);

    socket.on('join-room', (data) => {
        const roomId = cleanText(data && data.roomId, 100);
        const userName = cleanText(data && data.userName, 30);
        if (!roomId || !userName) return;

        // If this socket was already in a room, leave it first
        leaveCurrentRoom(socket);

        // Store which room this user is in
        userRooms[socket.id] = roomId;
        if (!rooms[roomId]) rooms[roomId] = {};
        rooms[roomId][socket.id] = { name: userName, micOn: true, camOn: true };

        socket.join(roomId);
        socket.to(roomId).emit('user-connected', {
            userId: socket.id,
            userName: userName
        });
        broadcastParticipants(roomId);
    });

    // A user turned their mic or camera on/off
    socket.on('media-state', (data) => {
        const roomId = userRooms[socket.id];
        const user = rooms[roomId] && rooms[roomId][socket.id];
        if (!user) return;

        user.micOn = !!(data && data.micOn);
        user.camOn = !!(data && data.camOn);
        broadcastParticipants(roomId);
    });

    socket.on('signal', (data) => {
        socket.to(data.roomId).emit('signal', {
            sender: socket.id,
            type: data.type,
            target: data.target,
            payload: data.payload
        });
    });

    socket.on('user-disconnected', () => {
        leaveCurrentRoom(socket);
    });

    socket.on('send-message', (data) => {
        // Use socket.broadcast.to() so message only goes to OTHERS, not back to sender
        socket.broadcast.to(data.roomId).emit('receive-message', {
            message: data.message,
            senderName: data.senderName
        });
    });

    socket.on('disconnect', () => {
        console.log('User disconnected:', socket.id);
        leaveCurrentRoom(socket);
    });
});

const PORT = process.env.PORT || 3000;
http.listen(PORT, '0.0.0.0', () => console.log(`Server is running on port ${PORT}!`));