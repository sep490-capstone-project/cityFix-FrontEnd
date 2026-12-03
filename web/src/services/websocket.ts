import { Client, IMessage, StompSubscription } from '@stomp/stompjs';
import { APP_CONFIG } from '../config';
import { getAccessToken, getRefreshToken, isTokenExpired, refreshAccessToken } from './auth';
import { NotificationItem } from './notifications';

const BASE_URL = APP_CONFIG.API_BASE_URL.replace(/\/+$/, '');
const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function buildSockJsRawWebSocketUrl(): string {
  const wsBase = BASE_URL.replace(/^https:\/\//i, 'wss://').replace(/^http:\/\//i, 'ws://');
  // Kết nối thẳng tới raw WebSocket transport của SockJS (/ws/websocket) giống Mobile để tránh lỗi CORS từ XHR /ws/info
  return `${wsBase}/ws/websocket`;
}

export type NotificationListener = (notification: NotificationItem) => void;
export type WsStatusListener = (connected: boolean) => void;

let stompClient: Client | null = null;
let activeUserId: string | null = null;
let activeSubscription: StompSubscription | null = null;
let connectedState = false;

const notificationListeners = new Set<NotificationListener>();
const statusListeners = new Set<WsStatusListener>();
const recentNotificationIds: string[] = [];

function notifyStatusChange(next: boolean): void {
  if (connectedState === next) return;
  connectedState = next;
  statusListeners.forEach((fn) => {
    try {
      fn(next);
    } catch {
      // Ignore listener error
    }
  });
}

function recordAndCheckDuplicate(id?: string): boolean {
  if (!id) return false;
  if (recentNotificationIds.includes(id)) return true;
  recentNotificationIds.push(id);
  if (recentNotificationIds.length > 100) {
    recentNotificationIds.shift();
  }
  return false;
}

function dispatchNotification(item: NotificationItem): void {
  if (recordAndCheckDuplicate(item.notificationId)) return;
  notificationListeners.forEach((fn) => {
    try {
      fn(item);
    } catch (err) {
      console.warn('[WebSocket] Notification listener error:', err);
    }
  });
}

/**
 * Kết nối STOMP WebSocket qua SockJS tới /ws và subscribe /topic/notifications/{userId}
 * Lưu ý: Backend kiểm tra userId phải khớp UUID của user đang đăng nhập.
 */
export function connectWebSocket(userId?: string | null): void {
  const cleanUserId = (userId || '').trim();
  if (!cleanUserId || !UUID_REGEX.test(cleanUserId)) {
    return;
  }

  const token = getAccessToken();
  if (!token) {
    return;
  }

  // Nếu đã kết nối (hoặc đang kết nối) đúng userId này rồi thì không khởi tạo lại
  if (stompClient && activeUserId === cleanUserId && (stompClient.active || stompClient.connected)) {
    return;
  }

  // Ngắt kết nối cũ nếu đổi user
  if (stompClient) {
    disconnectWebSocket();
  }

  activeUserId = cleanUserId;
  const destination = `/topic/notifications/${cleanUserId}`;
  const brokerURL = buildSockJsRawWebSocketUrl();

  const client = new Client({
    brokerURL,
    reconnectDelay: 5000,
    heartbeatIncoming: 15000,
    heartbeatOutgoing: 15000,
    debug: () => {
      // Tắt log frame STOMP chi tiết ở production
    },
    beforeConnect: async () => {
      let activeTok = getAccessToken();
      if (activeTok && isTokenExpired(activeTok) && getRefreshToken()) {
        const refreshed = await refreshAccessToken(undefined, activeTok);
        if (refreshed?.accessToken) {
          activeTok = refreshed.accessToken;
        }
      }
      if (!activeTok) {
        // Không còn token hợp lệ -> dừng reconnect
        client.deactivate();
        return;
      }
      client.connectHeaders = {
        Authorization: `Bearer ${activeTok}`,
      };
    },
    onConnect: () => {
      console.info(`[WebSocket] Connected (${brokerURL}) -> subscribing ${destination}`);
      notifyStatusChange(true);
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
            dispatchNotification(parsed);
          }
        } catch (err) {
          console.warn('[WebSocket] Không thể parse payload thông báo:', err);
        }
      });
    },
    onStompError: (frame) => {
      console.warn('[WebSocket] STOMP error:', frame.headers?.message || frame.body);
      notifyStatusChange(false);
    },
    onWebSocketClose: () => {
      notifyStatusChange(false);
    },
    onDisconnect: () => {
      notifyStatusChange(false);
    },
  });

  stompClient = client;
  client.activate();
}

export function disconnectWebSocket(): void {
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
  notifyStatusChange(false);
}

export function isWebSocketConnected(): boolean {
  return connectedState && Boolean(stompClient?.connected);
}

export function subscribeWebSocketNotification(listener: NotificationListener): () => void {
  notificationListeners.add(listener);
  return () => {
    notificationListeners.delete(listener);
  };
}

export function subscribeWebSocketStatus(listener: WsStatusListener): () => void {
  statusListeners.add(listener);
  listener(connectedState);
  return () => {
    statusListeners.delete(listener);
  };
}
