importScripts(
    "https://www.gstatic.com/firebasejs/11.0.2/firebase-app-compat.js"
);

importScripts(
    "https://www.gstatic.com/firebasejs/11.0.2/firebase-messaging-compat.js"
);

firebase.initializeApp({
    apiKey: "YOUR_API_KEY",
    authDomain: "YOUR_PROJECT.firebaseapp.com",
    projectId: "YOUR_PROJECT_ID",
    storageBucket: "YOUR_PROJECT.appspot.com",
    messagingSenderId: "YOUR_SENDER_ID",
    appId: "YOUR_APP_ID"
});

const messaging = firebase.messaging();

messaging.onBackgroundMessage((payload) => {

    console.log("Background notification:", payload);

    const title =
        payload.notification?.title || "New Chat Message";

    const options = {
        body: payload.notification?.body ||
              payload.data?.message ||
              "You received a new message",

        icon: "/notification-icon.png",

        data: {
            chatId: payload.data?.chatId
        }
    };

    self.registration.showNotification(title, options);
});

self.addEventListener("notificationclick", (event) => {

    event.notification.close();

    const chatId = event.notification.data?.chatId;

    event.waitUntil(
        clients.openWindow(
            chatId
                ? `/chat/${encodeURIComponent(chatId)}`
                : "/"
        )
    );
});