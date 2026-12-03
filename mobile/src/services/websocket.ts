import { Client, IMessage, StompSubscription } from '@stomp/stompjs';
import { AppState, AppStateStatus } from 'react-native';
import {
  NotificationItem,
  getValidAccessToken,
  isTokenExpired,
  refreshAccessToken,
} from '../api';

const API_BASE_URL = (process.env.EXPO_PUBLIC_API_BASE_URL || 'https://api.cityfix.cloud').replace(
  /\/+$/,
  ''
);
const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function buildSockJsRawWebSocketUrl(): string {
  const wsBase = API_BASE_URL.replace(/^https:\/\//i, 'wss://').replace(/^http:\/\//i, 'ws://');
  // Backend bật .withSockJS() tại /ws -> endpoint raw WebSocket transport của SockJS là /ws/websocket
  return `${wsBase}/ws/websocket`;
}

export type MobileNotificationListener = (notification: NotificationItem) => void;

let stompClient: Client | null = null;
let activeUserId: string | null = null;
let activeSubscription: StompSubscription | null = null;
let connectedState = false;
let appStateSub: { remove: () => void } | null = null;

const listeners = new Set<MobileNotificationListener>();
const recentIds: string[] = [];

function isDuplicate(id?: string): boolean {
  if (!id) return false;
  if (recentIds.includes(id)) return true;
  recentIds.push(id);
  if (recentIds.length > 100) {
    recentIds.shift();
  }
  return false;
}

function emitNotification(item: NotificationItem): void {
  if (isDuplicate(item.notificationId)) return;
  listeners.forEach((fn) => {
    try {
      fn(item);
    } catch (err) {
      console.warn('[Mobile WS] Notification listener error:', err);
    }
  });
}

function ensureAppStateListener(): void {
  if (appStateSub) return;
  appStateSub = AppState.addEventListener('change', (nextState: AppStateStatus) => {
    if (nextState === 'active') {
      if (activeUserId && stompClient && !stompClient.active) {
        try {
          stompClient.activate();
        } catch {
          // ignore
        }
      }
    } else if (nextState === 'background') {
      if (stompClient && stompClient.active) {
        try {
          stompClient.deactivate();
        } catch {
          // ignore
        }
        connectedState = false;
      }
    }
  });
}

/**
 * Kết nối STOMP WebSocket trên Mobile tới wss://.../ws/websocket
 * Subscribe kênh cá nhân: /topic/notifications/{userId}
 */
export function connectMobileWebSocket(userId?: string | null): void {
  const cleanUserId = (userId || '').trim();
  if (!cleanUserId || !UUID_REGEX.test(cleanUserId)) {
    return;
  }

  if (stompClient && activeUserId === cleanUserId && (stompClient.active || stompClient.connected)) {
    return;
  }

  if (stompClient) {
    disconnectMobileWebSocket();
  }

  activeUserId = cleanUserId;
  const destination = `/topic/notifications/${cleanUserId}`;
  const brokerURL = buildSockJsRawWebSocketUrl();

  const client = new Client({
    brokerURL,
    reconnectDelay: 5000,
    heartbeatIncoming: 15000,
    heartbeatOutgoing: 15000,
    // Bắt buộc cho React Native Hermes để xử lý chuẩn STOMP frame
    forceBinaryWSFrames: true,
    appendMissingNULLonIncoming: true,
    debug: () => {
      // Tắt log chi tiết ở production
    },
    beforeConnect: async () => {
      let token = await getValidAccessToken();
      if (token && isTokenExpired(token)) {
        const refreshed = await refreshAccessToken();
        if (refreshed?.accessToken) {
          token = refreshed.accessToken;
        }
      }
      if (!token) {
        client.deactivate();
        return;
      }
      client.connectHeaders = {
        Authorization: `Bearer ${token}`,
      };
    },
    onConnect: () => {
      connectedState = true;
      if (activeSubscription) {
        try {
          activeSubscription.unsubscribe();
        } catch {
          // ignore
        }
        activeSubscription = null;
      }

      activeSubscription = client.subscribe(destination, (message: IMessage) => {
        try {
          const parsed = JSON.parse(message.body) as NotificationItem;
          if (parsed && typeof parsed === 'object') {
            emitNotification(parsed);
          }
        } catch (err) {
          console.warn('[Mobile WS] Parse payload error:', err);
        }
      });
    },
    onStompError: (frame) => {
      console.warn('[Mobile WS] STOMP error:', frame.headers?.message || frame.body);
      connectedState = false;
    },
    onWebSocketClose: () => {
      connectedState = false;
    },
    onDisconnect: () => {
      connectedState = false;
    },
  });

  stompClient = client;
  ensureAppStateListener();
  client.activate();
}

export function disconnectMobileWebSocket(): void {
  if (activeSubscription) {
    try {
      activeSubscription.unsubscribe();
    } catch {
      // ignore
    }
    activeSubscription = null;
  }
  if (stompClient) {
    const target = stompClient;
    stompClient = null;
    activeUserId = null;
    try {
      target.deactivate();
    } catch {
      // ignore
    }
  } else {
    activeUserId = null;
  }
  connectedState = false;
}

export function isMobileWebSocketConnected(): boolean {
  return connectedState && Boolean(stompClient?.connected);
}

export function subscribeMobileNotifications(
  listener: MobileNotificationListener
): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
