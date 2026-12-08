import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  Pressable,
  FlatList,
  Keyboard,
  KeyboardAvoidingView,
  ScrollView,
  StyleSheet,
  StatusBar,
  Modal,
  Platform,
  Alert,
  ActivityIndicator,
  RefreshControl,
  Switch,
} from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Ionicons, Feather } from '@expo/vector-icons';
import { WebView } from 'react-native-webview';
import { AuthUser } from '../LoginScreen';
import {
  getMyReportedTickets,
  ReportedTicket,
  mapBackendStatus,
  updateProfile,
  updateMyPhoneNumber,
  getProfile,
  ApiError,
} from '../../api';
import {
  FIREBASE_CONFIG,
  formatPhoneNumberE164,
  formatPhoneDisplay,
} from '../../constants/firebaseConfig';
import {
  VN_PROVINCES_2025,
  Province2025,
  getWardsForProvince2025,
  findProvince2025ByName,
  removeVietnameseTones,
  formatWardName,
  formatProvinceName,
  formatStandardAddress,
} from '../../constants/vnProvinces2025';

const WebViewComponent = WebView as any;

function buildChangePhoneFirebaseHtml(phoneE164: string): string {
  const configJson = JSON.stringify(FIREBASE_CONFIG);
  return `<!DOCTYPE html>
<html lang="vi">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no" />
  <title>Xác thực SĐT mới Firebase</title>
  <style>
    * { box-sizing: border-box; margin: 0; padding: 0; }
    body {
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
      background: transparent;
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      min-height: 96px;
      padding: 6px;
    }
    #recaptcha-wrapper {
      display: flex;
      justify-content: center;
      align-items: center;
      min-height: 80px;
      width: 100%;
    }
    .status-text {
      font-size: 11px;
      color: #64748b;
      text-align: center;
      margin-top: 4px;
    }
  </style>
</head>
<body>
  <div id="recaptcha-wrapper">
    <div id="recaptcha-container"></div>
  </div>
  <div id="status" class="status-text">Đang khởi tạo bảo mật reCAPTCHA...</div>

  <script type="module">
    import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.0/firebase-app.js";
    import { getAuth, RecaptchaVerifier, signInWithPhoneNumber } from "https://www.gstatic.com/firebasejs/10.12.0/firebase-auth.js";

    const postToRN = (data) => {
      if (window.ReactNativeWebView && window.ReactNativeWebView.postMessage) {
        window.ReactNativeWebView.postMessage(JSON.stringify(data));
      }
    };

    const statusEl = document.getElementById('status');
    const targetPhone = ${JSON.stringify(phoneE164)};

    try {
      const firebaseConfig = ${configJson};
      const app = initializeApp(firebaseConfig);
      const auth = getAuth(app);
      auth.languageCode = 'vi';

      window.recaptchaVerifier = new RecaptchaVerifier(auth, 'recaptcha-container', {
        size: 'normal',
        callback: async (token) => {
          statusEl.innerText = 'Đã xác minh bảo mật! Đang gửi mã OTP...';
          postToRN({ type: 'RECAPTCHA_SOLVED', token });
          await window.triggerSendOtp(targetPhone);
        },
        'expired-callback': () => {
          statusEl.innerText = 'Mã bảo mật đã hết hạn. Vui lòng tích lại.';
          postToRN({ type: 'RECAPTCHA_EXPIRED' });
        }
      });

      window.recaptchaVerifier.render().then(() => {
        statusEl.innerText = 'Tích vào ô xác minh bên trên để nhận mã OTP qua SMS';
        postToRN({ type: 'RECAPTCHA_READY' });
      }).catch((err) => {
        statusEl.innerText = 'Lỗi tải reCAPTCHA: ' + (err.message || err);
        postToRN({ type: 'ERROR', message: err.message || 'Không thể tải reCAPTCHA', code: err.code });
      });

      window.triggerSendOtp = async (phoneToUse) => {
        try {
          postToRN({ type: 'SENDING_OTP' });
          const confirmationResult = await signInWithPhoneNumber(auth, phoneToUse || targetPhone, window.recaptchaVerifier);
          window.confirmationResult = confirmationResult;
          statusEl.innerText = 'Mã OTP đã gửi đến ' + (phoneToUse || targetPhone);
          postToRN({ type: 'OTP_SENT' });
        } catch (err) {
          statusEl.innerText = 'Lỗi gửi SMS: ' + (err.message || err.code || '');
          postToRN({
            type: 'ERROR',
            message: err.message || 'Không thể gửi tin nhắn OTP',
            code: err.code || 'unknown'
          });
        }
      };

      window.confirmOtpCode = async (otpCode) => {
        try {
          if (!window.confirmationResult) {
            postToRN({
              type: 'VERIFY_ERROR',
              message: 'Phiên xác thực chưa sẵn sàng. Vui lòng gửi lại mã OTP.'
            });
            return;
          }
          const result = await window.confirmationResult.confirm(String(otpCode).trim());
          const idToken = await result.user.getIdToken(true);
          postToRN({ type: 'FIREBASE_VERIFIED', idToken });
        } catch (err) {
          postToRN({
            type: 'VERIFY_ERROR',
            message: err.message || 'Mã OTP không chính xác hoặc đã hết hạn',
            code: err.code || 'invalid-code'
          });
        }
      };
    } catch (initErr) {
      postToRN({
        type: 'ERROR',
        message: initErr.message || 'Không thể khởi tạo Firebase Auth'
      });
    }
  </script>
</body>
</html>`;
}

function mapPhoneFirebaseError(code?: string, rawMessage?: string): string {
  if (!code && !rawMessage) return 'Đã xảy ra lỗi khi xác thực số điện thoại.';
  const c = (code || '').toLowerCase();
  if (c.includes('invalid-phone-number')) {
    return 'Số điện thoại không đúng định dạng hợp lệ (+84...).';
  }
  if (c.includes('too-many-requests') || c.includes('quota-exceeded')) {
    return 'Số điện thoại này đã yêu cầu mã OTP quá nhiều lần. Vui lòng thử lại sau ít phút.';
  }
  if (c.includes('invalid-verification-code')) {
    return 'Mã OTP bạn nhập không chính xác. Vui lòng kiểm tra lại tin nhắn SMS.';
  }
  if (c.includes('code-expired') || c.includes('session-expired')) {
    return 'Mã OTP đã hết hạn. Vui lòng bấm gửi lại mã mới.';
  }
  if (c.includes('captcha-check-failed')) {
    return 'Xác minh bảo mật reCAPTCHA không thành công. Vui lòng thử lại.';
  }
  return rawMessage || 'Xác thực không thành công. Vui lòng thử lại.';
}

interface Props {
  navigate: (screen: string, params?: any) => void;
  authUser: AuthUser | null;
  onLogout: () => void;
  onUpdateUser: (updated: AuthUser) => void;
  openTicket?: (id: string, ticketObj?: ReportedTicket) => void;
}


export default function ProfileScreen({
  navigate,
  authUser,
  onLogout,
  onUpdateUser,
  openTicket,
}: Props) {
  const [showLogoutDialog, setShowLogoutDialog] = useState(false);
  const [editMode, setEditMode] = useState(false);
  const [saving, setSaving] = useState(false);
  const [editFullName, setEditFullName] = useState(authUser?.fullName ?? '');
  const [editPhone, setEditPhone] = useState(authUser?.phone ?? '');
  const [editEmail, setEditEmail] = useState(authUser?.email ?? '');
  const [editWard, setEditWard] = useState(authUser?.ward ?? '');
  const [editAddress, setEditAddress] = useState(authUser?.address ?? '');
  const [editProvince, setEditProvince] = useState(authUser?.province ?? '');
  const [saveSuccess, setSaveSuccess] = useState(false);
  const [realTickets, setRealTickets] = useState<ReportedTicket[]>([]);
  const [totalReportsCount, setTotalReportsCount] = useState<number>(0);
  const [refreshing, setRefreshing] = useState(false);

  // Settings States (Push Notification, Terms Modal)
  const [pushEnabled, setPushEnabled] = useState<boolean>(true);
  const [pushStatusAlert, setPushStatusAlert] = useState<boolean>(true);
  const [pushSosAlert, setPushSosAlert] = useState<boolean>(true);
  const [settingModal, setSettingModal] = useState<'push' | 'terms' | null>(null);

  // States cho Modal cập nhật số điện thoại qua OTP Firebase (PUT /api/v1/profile/phone)
  const [phoneModalVisible, setPhoneModalVisible] = useState(false);
  const [newPhoneInput, setNewPhoneInput] = useState('');
  const [phoneStep, setPhoneStep] = useState<'input' | 'recaptcha' | 'otp'>('input');
  const [phoneOtp, setPhoneOtp] = useState('');
  const [sendingPhoneOtp, setSendingPhoneOtp] = useState(false);
  const [verifyingPhoneOtp, setVerifyingPhoneOtp] = useState(false);
  const [phoneError, setPhoneError] = useState('');
  const [phoneCountdown, setPhoneCountdown] = useState(0);
  const [phoneWebViewKey, setPhoneWebViewKey] = useState(1);
  const [phoneOtpFocused, setPhoneOtpFocused] = useState(false);
  const [keyboardHeight, setKeyboardHeight] = useState<number>(0);

  useEffect(() => {
    const showEvt = Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';
    const hideEvt = Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide';
    const showSub = Keyboard.addListener(showEvt, (e) => {
      setKeyboardHeight(e.endCoordinates?.height || 0);
    });
    const hideSub = Keyboard.addListener(hideEvt, () => {
      setKeyboardHeight(0);
    });
    return () => {
      showSub.remove();
      hideSub.remove();
    };
  }, []);

  const phoneOtpInputRef = useRef<any>(null);
  const phoneWebViewRef = useRef<any>(null);
  const phoneWebConfirmationRef = useRef<any>(null);

  const cleanNewPhone = newPhoneInput.replace(/[\s-]/g, '');
  const isNewPhoneValid =
    /^0\d{9,10}$/.test(cleanNewPhone) &&
    cleanNewPhone !== (authUser?.phone || '').replace(/[\s-]/g, '');
  const newPhoneE164 = formatPhoneNumberE164(cleanNewPhone);
  const newPhonePretty = formatPhoneDisplay(cleanNewPhone);

  useEffect(() => {
    if (phoneCountdown <= 0) return;
    const t = setInterval(() => {
      setPhoneCountdown((c) => (c > 0 ? c - 1 : 0));
    }, 1000);
    return () => clearInterval(t);
  }, [phoneCountdown]);

  // Khởi tạo Firebase reCAPTCHA trên nền tảng Web khi người dùng đã bấm xác nhận số điện thoại mới (phoneStep === 'recaptcha')
  useEffect(() => {
    if (
      Platform.OS !== 'web' ||
      !phoneModalVisible ||
      !isNewPhoneValid ||
      phoneStep !== 'recaptcha'
    ) {
      return;
    }
    let mounted = true;

    const initWebPhoneAuth = async () => {
      try {
        const firebaseApp = await import('firebase/app');
        const firebaseAuth = await import('firebase/auth');
        const app =
          firebaseApp.getApps().length > 0
            ? firebaseApp.getApp()
            : firebaseApp.initializeApp(FIREBASE_CONFIG);
        const auth = firebaseAuth.getAuth(app);
        auth.languageCode = 'vi';

        setTimeout(() => {
          if (!mounted) return;
          const container = document.getElementById('profile-phone-web-recaptcha');
          if (!container) return;
          container.innerHTML = '';

          const verifier = new firebaseAuth.RecaptchaVerifier(
            auth,
            'profile-phone-web-recaptcha',
            {
              size: 'normal',
              callback: async () => {
                if (!mounted) return;
                setPhoneError('');
                setSendingPhoneOtp(true);
                try {
                  const confirmRes = await firebaseAuth.signInWithPhoneNumber(
                    auth,
                    newPhoneE164,
                    verifier
                  );
                  phoneWebConfirmationRef.current = confirmRes;
                  setSendingPhoneOtp(false);
                  setPhoneStep('otp');
                  setPhoneCountdown(60);
                  setTimeout(() => phoneOtpInputRef.current?.focus(), 200);
                } catch (err: any) {
                  setSendingPhoneOtp(false);
                  setPhoneError(mapPhoneFirebaseError(err?.code, err?.message));
                }
              },
            }
          );
          verifier.render();
        }, 300);
      } catch (e: any) {
        if (mounted) {
          setPhoneError(e?.message || 'Không thể khởi tạo Firebase.');
        }
      }
    };

    initWebPhoneAuth();
    return () => {
      mounted = false;
    };
  }, [phoneModalVisible, isNewPhoneValid, newPhoneE164, phoneStep, phoneWebViewKey]);

  const openChangePhoneModal = (prefillPhone?: string) => {
    Keyboard.dismiss();
    setNewPhoneInput(prefillPhone || '');
    setPhoneStep('input');
    setPhoneOtp('');
    setPhoneError('');
    setSendingPhoneOtp(false);
    setVerifyingPhoneOtp(false);
    setPhoneCountdown(0);
    setPhoneWebViewKey((k) => k + 1);
    setPhoneModalVisible(true);
  };

  const handleFinalizePhoneUpdate = async (firebaseIdToken: string) => {
    if (!authUser) return;
    setVerifyingPhoneOtp(true);
    setPhoneError('');
    try {
      const updatedProfile = await updateMyPhoneNumber(firebaseIdToken, cleanNewPhone);
      const updatedPhone = updatedProfile?.phoneNumber || cleanNewPhone;
      const updatedUser: AuthUser = {
        ...authUser,
        fullName: updatedProfile?.fullName || authUser.fullName,
        phone: updatedPhone,
        address: updatedProfile?.address ?? authUser.address,
        province: updatedProfile?.province ?? authUser.province,
        ward: updatedProfile?.ward ?? authUser.ward,
      };
      onUpdateUser(updatedUser);
      setEditPhone(updatedPhone);
      setPhoneModalVisible(false);
      setSaveSuccess(true);
      setTimeout(() => setSaveSuccess(false), 3000);
      Alert.alert(
        'Cập nhật thành công',
        `Số điện thoại của bạn đã được cập nhật thành ${formatPhoneDisplay(updatedPhone)}.`
      );
    } catch (err: any) {
      setPhoneError(
        err instanceof ApiError
          ? err.message
          : err?.message || 'Không thể cập nhật số điện thoại mới. Vui lòng thử lại.'
      );
    } finally {
      setVerifyingPhoneOtp(false);
    }
  };

  const handlePhoneWebViewMessage = (event: any) => {
    try {
      const data = JSON.parse(event.nativeEvent.data);
      switch (data.type) {
        case 'RECAPTCHA_READY':
          setSendingPhoneOtp(false);
          break;
        case 'RECAPTCHA_SOLVED':
        case 'SENDING_OTP':
          setPhoneError('');
          setSendingPhoneOtp(true);
          break;
        case 'OTP_SENT':
          setSendingPhoneOtp(false);
          setPhoneError('');
          setPhoneStep('otp');
          setPhoneCountdown(60);
          setTimeout(() => phoneOtpInputRef.current?.focus(), 250);
          break;
        case 'FIREBASE_VERIFIED':
          if (data.idToken) {
            handleFinalizePhoneUpdate(data.idToken);
          }
          break;
        case 'VERIFY_ERROR':
          setVerifyingPhoneOtp(false);
          setPhoneError(mapPhoneFirebaseError(data.code, data.message));
          break;
        case 'ERROR':
          setSendingPhoneOtp(false);
          setVerifyingPhoneOtp(false);
          setPhoneError(mapPhoneFirebaseError(data.code, data.message));
          break;
      }
    } catch {
      // ignore
    }
  };

  const handleVerifyPhoneOtp = async (overrideOtp?: string) => {
    Keyboard.dismiss();
    const targetOtp = overrideOtp !== undefined ? overrideOtp : phoneOtp;
    const cleanOtp = targetOtp.replace(/\D/g, '').trim();
    if (cleanOtp.length < 6) {
      setPhoneError('Vui lòng nhập đủ 6 chữ số mã OTP.');
      return;
    }

    setVerifyingPhoneOtp(true);
    setPhoneError('');

    if (Platform.OS === 'web') {
      try {
        if (!phoneWebConfirmationRef.current) {
          setPhoneError('Phiên xác thực chưa sẵn sàng. Vui lòng gửi lại mã OTP.');
          setPhoneStep('input');
          setVerifyingPhoneOtp(false);
          return;
        }
        const result = await phoneWebConfirmationRef.current.confirm(cleanOtp);
        const idToken = await result.user.getIdToken(true);
        await handleFinalizePhoneUpdate(idToken);
      } catch (err: any) {
        setVerifyingPhoneOtp(false);
        setPhoneError(mapPhoneFirebaseError(err?.code, err?.message));
      }
      return;
    }

    phoneWebViewRef.current?.injectJavaScript(
      `window.confirmOtpCode && window.confirmOtpCode(${JSON.stringify(cleanOtp)}); true;`
    );
  };

  const handleConfirmNewPhone = () => {
    Keyboard.dismiss();
    if (!/^0\d{9,10}$/.test(cleanNewPhone)) {
      setPhoneError('Vui lòng nhập số điện thoại hợp lệ (10 đến 11 chữ số, bắt đầu bằng số 0).');
      return;
    }
    if (cleanNewPhone === (authUser?.phone || '').replace(/[\s-]/g, '')) {
      setPhoneError('Số điện thoại mới trùng với số hiện tại của bạn. Vui lòng nhập số khác.');
      return;
    }
    setPhoneError('');
    setPhoneWebViewKey((k) => k + 1);
    setPhoneStep('recaptcha');
  };

  const handlePhoneOtpChange = (val: string) => {
    const clean = val.replace(/\D/g, '').slice(0, 6);
    setPhoneOtp(clean);
    if (phoneError) setPhoneError('');
  };

  useEffect(() => {
    (async () => {
      try {
        const [savedPush, savedStatusAlert, savedSosAlert] = await Promise.all([
          AsyncStorage.getItem('@cityfix_push_enabled'),
          AsyncStorage.getItem('@cityfix_push_status'),
          AsyncStorage.getItem('@cityfix_push_sos'),
        ]);
        if (savedPush !== null) setPushEnabled(savedPush === 'true');
        if (savedStatusAlert !== null) setPushStatusAlert(savedStatusAlert === 'true');
        if (savedSosAlert !== null) setPushSosAlert(savedSosAlert === 'true');
      } catch {}
    })();
  }, []);

  const handleTogglePushMain = async (val: boolean) => {
    setPushEnabled(val);
    if (!val) {
      setPushStatusAlert(false);
      setPushSosAlert(false);
    } else {
      setPushStatusAlert(true);
      setPushSosAlert(true);
    }
    try {
      await AsyncStorage.setItem('@cityfix_push_enabled', String(val));
      await AsyncStorage.setItem('@cityfix_push_status', String(val));
      await AsyncStorage.setItem('@cityfix_push_sos', String(val));
    } catch {}
  };

  // Picker modal state for 2025 Merged Provinces & Wards
  const [pickerMode, setPickerMode] = useState<'province' | 'ward' | null>(null);
  const [pickerSearch, setPickerSearch] = useState('');
  const [availableWards, setAvailableWards] = useState<string[]>([]);
  const [loadingWards, setLoadingWards] = useState(false);

  const selectedProvinceObj = useMemo<Province2025 | undefined>(
    () => findProvince2025ByName(editProvince),
    [editProvince],
  );

  useEffect(() => {
    let active = true;
    if (!selectedProvinceObj) {
      setAvailableWards([]);
      return;
    }
    setAvailableWards(selectedProvinceObj.defaultWards);
    setLoadingWards(true);
    getWardsForProvince2025(selectedProvinceObj)
      .then((wards) => {
        if (active) setAvailableWards(wards);
      })
      .finally(() => {
        if (active) setLoadingWards(false);
      });
    return () => {
      active = false;
    };
  }, [selectedProvinceObj]);

  const filteredProvinces = useMemo(() => {
    const q = removeVietnameseTones(pickerSearch.trim());
    if (!q) return VN_PROVINCES_2025;
    return VN_PROVINCES_2025.filter(
      (p) =>
        removeVietnameseTones(p.name).includes(q) ||
        (p.mergedFrom && removeVietnameseTones(p.mergedFrom).includes(q)),
    );
  }, [pickerSearch]);

  const filteredWards = useMemo(() => {
    const q = removeVietnameseTones(pickerSearch.trim());
    if (!q) return availableWards;
    return availableWards.filter((w) => removeVietnameseTones(w).includes(q));
  }, [availableWards, pickerSearch]);

  const handleSelectProvince = (prov: Province2025, autoOpenWard = false) => {
    Keyboard.dismiss();
    const formatted = formatProvinceName(prov.name);
    const isDifferent = formatted !== editProvince;
    setEditProvince(formatted);
    if (isDifferent) {
      setEditWard('');
    }
    setPickerSearch('');
    if (autoOpenWard) {
      setPickerMode('ward');
    } else {
      setPickerMode(null);
    }
  };

  const handleSelectWard = (w: string) => {
    Keyboard.dismiss();
    const formatted = formatWardName(w);
    setEditWard(formatted);
    setPickerSearch('');
    setPickerMode(null);
  };

  useEffect(() => {
    getProfile()
      .then((profile) => {
        if (profile && authUser) {
          onUpdateUser({
            ...authUser,
            fullName: profile.fullName || authUser.fullName,
            phone: profile.phoneNumber || authUser.phone,
            address: profile.address ?? authUser.address,
            province: profile.province ?? authUser.province,
            ward: profile.ward ?? authUser.ward,
          });
        }
      })
      .catch((e) => console.log('Profile fetch note:', e?.message));

    getMyReportedTickets(null, 0, 100, 'createdAt,desc')
      .then((res) => {
        if (res && Array.isArray(res.content)) {
          setRealTickets(res.content);
          setTotalReportsCount(res.totalElements ?? res.content.length);
        }
      })
      .catch((e) => console.log('Profile tickets fetch note:', e?.message));
  }, []);

  const initials = (authUser?.fullName?.trim() || '?')
    .split(/\s+/)
    .map((w: string) => w[0])
    .slice(-2)
    .join('')
    .toUpperCase();

  const totalTickets = (totalReportsCount && totalReportsCount > realTickets.length) ? totalReportsCount : realTickets.length;
  const processingCount = realTickets.filter(
    (t) => mapBackendStatus(t.status).statusKey === 'processing'
  ).length;
  const doneCount = realTickets.filter(
    (t) => mapBackendStatus(t.status).statusKey === 'done'
  ).length;

  const stats = [
    { value: String(totalTickets), label: 'Phản ánh đã gửi', filterKey: 'all' as const },
    { value: String(processingCount), label: 'Đang xử lý', filterKey: 'processing' as const },
    { value: String(doneCount), label: 'Hoàn thành', filterKey: 'done' as const },
  ];

  function startEdit() {
    setEditPhone(authUser?.phone ?? '');
    setEditFullName(authUser?.fullName ?? '');
    setEditEmail(authUser?.email ?? '');
    setEditWard(authUser?.ward ?? '');
    setEditAddress(authUser?.address ?? '');
    setEditProvince(authUser?.province ?? '');
    setEditMode(true);
    setSaveSuccess(false);
  }

  async function saveEdit() {
    if (!authUser || saving) return;

    const trimmedFullName = editFullName.trim();
    if (!trimmedFullName || trimmedFullName.length < 2) {
      Alert.alert('Thiếu thông tin', 'Vui lòng nhập họ và tên hợp lệ (tối thiểu 2 ký tự).');
      return;
    }
    if (!editProvince.trim()) {
      Alert.alert('Thiếu thông tin', 'Vui lòng chọn Tỉnh / Thành phố.');
      return;
    }
    if (!editWard.trim()) {
      Alert.alert('Thiếu thông tin', 'Vui lòng chọn Phường / Xã.');
      return;
    }
    if (!editAddress.trim()) {
      Alert.alert('Thiếu thông tin', 'Vui lòng nhập địa chỉ cư trú (số nhà, tên đường).');
      return;
    }

    const currentCleanPhone = (authUser.phone || '').replace(/[\s-]/g, '');
    const cleanPhone = (editPhone || authUser.phone || '').replace(/[\s-]/g, '');
    const phoneRegex = /^\d{10,11}$/;
    if (!phoneRegex.test(cleanPhone)) {
      Alert.alert(
        'Số điện thoại không hợp lệ',
        'Vui lòng nhập số điện thoại gồm 10 đến 11 chữ số.'
      );
      return;
    }

    const phoneChanged = cleanPhone !== currentCleanPhone;

    setSaving(true);
    try {
      const finalProvince = formatProvinceName(editProvince.trim());
      const finalWard = formatWardName(editWard.trim());
      const finalAddress = formatStandardAddress(editAddress.trim());

      const finalEmail = (editEmail || authUser.email || '').trim().toLowerCase();
      const updatedProfile = await updateProfile({
        ...(finalEmail ? { email: finalEmail } : {}),
        fullName: trimmedFullName,
        phoneNumber: currentCleanPhone || cleanPhone,
        address: finalAddress,
        province: finalProvince,
        ward: finalWard,
      });

      const updatedUser: AuthUser = {
        ...authUser,
        email: updatedProfile.email || finalEmail || authUser.email,
        fullName: updatedProfile.fullName || trimmedFullName,
        phone: updatedProfile.phoneNumber || currentCleanPhone,
        address: updatedProfile.address ?? finalAddress,
        province: updatedProfile.province ?? finalProvince,
        ward: updatedProfile.ward ?? finalWard,
      };

      onUpdateUser(updatedUser);
      setEditMode(false);
      setSaveSuccess(true);
      setTimeout(() => setSaveSuccess(false), 3000);

      // Nếu người dùng đổi sang số điện thoại mới, mở ngay Modal xác thực OTP Firebase để gọi PUT /api/v1/profile/phone
      if (phoneChanged) {
        openChangePhoneModal(cleanPhone);
      }
    } catch (err: any) {
      const msg =
        err instanceof ApiError
          ? err.message
          : err?.message || 'Không thể cập nhật thông tin. Vui lòng thử lại.';
      Alert.alert('Cập nhật thất bại', msg);
    } finally {
      setSaving(false);
    }
  }



  return (
    <View style={styles.container}>
      <StatusBar barStyle="dark-content" />
      <View style={styles.topAccentBar} />

      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      >
        <ScrollView
          style={styles.scrollArea}
          contentContainerStyle={{ paddingBottom: keyboardHeight > 0 ? keyboardHeight + 24 : 16 }}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => {
              setRefreshing(true);
              getMyReportedTickets(null, 0, 100, 'createdAt,desc')
                .then((res) => {
                  if (res && Array.isArray(res.content)) {
                    setRealTickets(res.content);
                    setTotalReportsCount(res.totalElements ?? res.content.length);
                  }
                })
                .finally(() => setRefreshing(false));
            }}
            colors={['#ea580c']}
            tintColor="#ea580c"
          />
        }
      >
        {/* Profile Hero Card */}
        <View style={styles.heroCard}>
          <View style={styles.heroMain}>
            <View style={styles.avatarBox}>
              <Text style={styles.avatarText}>{initials}</Text>
            </View>

            <View style={styles.heroInfo}>
              <Text style={styles.userName} numberOfLines={1}>
                {authUser?.fullName ?? 'Chưa cập nhật'}
              </Text>
              <Text style={styles.userPhone}>{authUser?.phone || '—'}</Text>
              <Text style={styles.userWard}>
                {(() => {
                  const rawW = (authUser?.ward || '').trim().replace(/\s+/g, ' ');
                  const p = (authUser?.province || '').trim();
                  let fw = '';
                  if (rawW) {
                    const asciiLower = removeVietnameseTones(rawW).toLowerCase();
                    if (/^(xa|thi tran|dac khu)\s+/.test(asciiLower)) {
                      fw = rawW;
                    } else {
                      let stripped = rawW;
                      while (true) {
                        const lower = removeVietnameseTones(stripped).toLowerCase();
                        if (lower.startsWith('phuong ')) {
                          stripped = stripped.slice(stripped.indexOf(' ') + 1).trim();
                        } else if (/^p\.\s*/.test(lower)) {
                          stripped = stripped.replace(/^p\.\s*/i, '').trim();
                        } else {
                          break;
                        }
                      }
                      fw = stripped ? `Phường ${stripped}` : rawW;
                    }
                  }
                  if (fw && p) return `${fw}, ${p}`;
                  return fw || p || '—';
                })()}
              </Text>
            </View>
          </View>

          {/* Stats Bar */}
          <View style={styles.statsGrid}>
            {stats.map((s, idx) => (
              <TouchableOpacity
                key={idx}
                style={styles.statBox}
                onPress={() => navigate('my-reports', { filter: s.filterKey })}
                activeOpacity={0.75}
              >
                <Text style={styles.statValue}>{s.value}</Text>
                <Text style={styles.statLabel}>{s.label}</Text>
              </TouchableOpacity>
            ))}
          </View>
        </View>

        <View style={styles.contentPadding}>
          {/* Account Info Section */}
          <View style={styles.sectionCard}>
            <View style={styles.cardHeader}>
              <Text style={styles.cardHeaderTitle}>THÔNG TIN TÀI KHOẢN</Text>
              {!editMode ? (
                <TouchableOpacity onPress={startEdit} style={styles.editBtn}>
                  <Feather name="edit-2" size={12} color="#ea580c" />
                  <Text style={styles.editBtnText}>Chỉnh sửa</Text>
                </TouchableOpacity>
              ) : (
                <View style={styles.editActionRow}>
                  <TouchableOpacity
                    onPress={() => setEditMode(false)}
                    disabled={saving}
                    style={styles.cancelBtn}
                  >
                    <Text style={styles.cancelBtnText}>Hủy</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    onPress={saveEdit}
                    style={[styles.saveBtn, saving && { opacity: 0.7 }]}
                    disabled={saving}
                  >
                    {saving ? (
                      <ActivityIndicator size="small" color="#ffffff" />
                    ) : (
                      <Text style={styles.saveBtnText}>Lưu</Text>
                    )}
                  </TouchableOpacity>
                </View>
              )}
            </View>

            {saveSuccess ? (
              <View style={styles.successBanner}>
                <Ionicons name="checkmark-circle" size={16} color="#16a34a" />
                <Text style={styles.successText}>Cập nhật thành công!</Text>
              </View>
            ) : null}

            <View style={styles.infoList}>
              {/* Full Name */}
              <View style={styles.infoRow}>
                <Text style={styles.infoLabel}>Họ và tên</Text>
                {editMode ? (
                  <TextInput
                    style={styles.infoInput}
                    value={editFullName}
                    onChangeText={setEditFullName}
                  />
                ) : (
                  <Text style={styles.infoValue}>{authUser?.fullName ?? '—'}</Text>
                )}
              </View>

              {/* Email (Read-only) */}
              <View style={styles.infoRow}>
                <Text style={styles.infoLabel}>Email</Text>
                {editMode ? (
                  <View style={styles.disabledInputWrapper}>
                    <Text style={styles.disabledInputText}>{authUser?.email || '—'}</Text>
                    <View style={styles.readOnlyBadge}>
                      <Text style={styles.readOnlyBadgeText}>Cố định</Text>
                    </View>
                  </View>
                ) : (
                  <Text style={styles.infoValue}>{authUser?.email || '—'}</Text>
                )}
              </View>

              {/* Phone (Editable via Firebase OTP -> PUT /api/v1/profile/phone) */}
              <View style={styles.infoRow}>
                <Text style={styles.infoLabel}>Số điện thoại</Text>
                <View style={{ flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end', gap: 8 }}>
                  <Text style={[styles.infoValue, { flex: 0 }]}>
                    {authUser?.phone || '—'}
                  </Text>
                  <TouchableOpacity
                    activeOpacity={0.75}
                    onPress={() => openChangePhoneModal('')}
                    style={{
                      flexDirection: 'row',
                      alignItems: 'center',
                      gap: 4,
                      backgroundColor: '#fff7ed',
                      borderWidth: 1,
                      borderColor: '#fdba74',
                      paddingHorizontal: 8,
                      paddingVertical: 4,
                      borderRadius: 7,
                    }}
                  >
                    <Ionicons name="shield-checkmark-outline" size={12} color="#ea580c" />
                    <Text style={{ fontSize: 10.5, fontWeight: '700', color: '#ea580c' }}>
                      Đổi SĐT
                    </Text>
                  </TouchableOpacity>
                </View>
              </View>

              {/* Province */}
              <View style={styles.infoRow}>
                <Text style={styles.infoLabel}>Tỉnh / Thành phố</Text>
                {editMode ? (
                  <TouchableOpacity
                    activeOpacity={0.75}
                    onPress={() => {
                      Keyboard.dismiss();
                      setPickerSearch('');
                      setPickerMode('province');
                    }}
                    style={styles.selectorBtn}
                  >
                    <Text
                      style={[
                        styles.selectorBtnText,
                        !editProvince && styles.selectorPlaceholderText,
                      ]}
                      numberOfLines={1}
                    >
                      {editProvince || 'Chọn Tỉnh / Thành phố'}
                    </Text>
                    <Ionicons name="chevron-down" size={15} color="#ea580c" />
                  </TouchableOpacity>
                ) : (
                  <Text style={styles.infoValue}>{authUser?.province || '—'}</Text>
                )}
              </View>

              {/* Ward / Area */}
              <View style={styles.infoRow}>
                <Text style={styles.infoLabel}>Phường / Xã</Text>
                {editMode ? (
                  <TouchableOpacity
                    activeOpacity={0.75}
                    onPress={() => {
                      Keyboard.dismiss();
                      setPickerSearch('');
                      if (!editProvince.trim()) {
                        setPickerMode('province');
                        return;
                      }
                      setPickerMode('ward');
                    }}
                    style={styles.selectorBtn}
                  >
                    <Text
                      style={[
                        styles.selectorBtnText,
                        !editWard && styles.selectorPlaceholderText,
                      ]}
                      numberOfLines={1}
                    >
                      {editWard ||
                        (editProvince
                          ? `Chọn Phường/Xã (${editProvince})`
                          : 'Chọn Tỉnh/TP trước')}
                    </Text>
                    <Ionicons name="chevron-down" size={15} color="#ea580c" />
                  </TouchableOpacity>
                ) : (
                  <Text style={styles.infoValue}>{authUser?.ward || '—'}</Text>
                )}
              </View>

              {/* Address */}
              <View style={styles.infoRow}>
                <Text style={styles.infoLabel}>Địa chỉ</Text>
                {editMode ? (
                  <TextInput
                    style={styles.infoInput}
                    value={editAddress}
                    onChangeText={setEditAddress}
                    placeholder="Số nhà, đường"
                  />
                ) : (
                  <Text style={styles.infoValue}>{authUser?.address || '—'}</Text>
                )}
              </View>
            </View>
          </View>

          {/* Settings Group */}
          <View style={[styles.sectionCard, { marginTop: 16 }]}>
            <View style={styles.cardHeader}>
              <Text style={styles.cardHeaderTitle}>CÀI ĐẶT</Text>
            </View>
            <View style={styles.settingsList}>
              {/* 1. Push Notifications */}
              <TouchableOpacity
                style={styles.settingItem}
                activeOpacity={0.75}
                onPress={() => setSettingModal('push')}
              >
                <View style={[styles.settingLeft, { flex: 1, paddingRight: 10 }]}>
                  <View style={[styles.settingIconBox, { backgroundColor: '#fff7ed' }]}>
                    <Ionicons name="notifications-outline" size={18} color="#ea580c" />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.settingText}>Thông báo đẩy</Text>
                    <Text style={styles.settingSubText} numberOfLines={1}>
                      {pushEnabled
                        ? 'Đang bật • Tiến độ hồ sơ & Cảnh báo SOS'
                        : 'Đang tắt • Chạm để cấu hình thông báo'}
                    </Text>
                  </View>
                </View>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                  <Switch
                    value={pushEnabled}
                    onValueChange={handleTogglePushMain}
                    trackColor={{ false: '#cbd5e1', true: '#fdba74' }}
                    thumbColor={pushEnabled ? '#ea580c' : '#f8fafc'}
                  />
                  <Ionicons name="chevron-forward" size={16} color="#94a3b8" />
                </View>
              </TouchableOpacity>

              {/* 2. Terms of Service */}
              <TouchableOpacity
                style={[styles.settingItem, { borderBottomWidth: 0 }]}
                activeOpacity={0.75}
                onPress={() => setSettingModal('terms')}
              >
                <View style={[styles.settingLeft, { flex: 1, paddingRight: 10 }]}>
                  <View style={[styles.settingIconBox, { backgroundColor: '#f0fdf4' }]}>
                    <Ionicons name="document-text-outline" size={18} color="#16a34a" />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.settingText}>Điều khoản sử dụng</Text>
                    <Text style={styles.settingSubText} numberOfLines={1}>
                      Quy định phản ánh, cam kết SLA & bảo mật dữ liệu
                    </Text>
                  </View>
                </View>
                <Ionicons name="chevron-forward" size={16} color="#94a3b8" />
              </TouchableOpacity>
            </View>
          </View>

          {/* Logout Action Button */}
          <TouchableOpacity
            style={styles.logoutBtn}
            onPress={() => setShowLogoutDialog(true)}
            activeOpacity={0.8}
          >
            <Ionicons name="log-out-outline" size={18} color="#dc2626" />
            <Text style={styles.logoutBtnText}>ĐĂNG XUẤT</Text>
          </TouchableOpacity>
        </View>
        </ScrollView>
      </KeyboardAvoidingView>

      {/* Bottom Navigation */}
      <View style={styles.bottomTabBar}>
        {[
          { id: 'home', label: 'Trang chủ', icon: 'home-outline' },
          { id: 'my-reports', label: 'Báo cáo', icon: 'document-text-outline' },
          { id: 'profile', label: 'Tài khoản', icon: 'person-outline' },
        ].map((tab) => {
          const active = tab.id === 'profile';
          return (
            <TouchableOpacity
              key={tab.id}
              style={styles.tabItem}
              onPress={() => navigate(tab.id)}
            >
              {active ? <View style={styles.tabActiveBar} /> : null}
              <Ionicons
                name={tab.icon as any}
                size={20}
                color={active ? '#f97316' : '#94a3b8'}
              />
              <Text style={[styles.tabLabel, active ? styles.tabLabelActive : null]}>
                {tab.label}
              </Text>
            </TouchableOpacity>
          );
        })}
      </View>

      {/* Logout Confirmation Bottom Modal */}
      <Modal
        visible={showLogoutDialog}
        transparent
        animationType="slide"
        onRequestClose={() => setShowLogoutDialog(false)}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.modalContent}>
            <View style={styles.modalHandle} />
            <View style={styles.modalHeaderRow}>
              <View style={styles.modalIconBox}>
                <Ionicons name="log-out-outline" size={22} color="#dc2626" />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.modalTitle}>Xác nhận đăng xuất</Text>
                <Text style={styles.modalSubText}>
                  Bạn có chắc chắn muốn đăng xuất khỏi tài khoản CityFix? Bạn sẽ cần
                  đăng nhập lại để tiếp tục gửi và theo dõi báo cáo phản ánh.
                </Text>
              </View>
            </View>

            <View style={styles.modalActions}>
              <TouchableOpacity
                style={styles.stayBtn}
                onPress={() => setShowLogoutDialog(false)}
              >
                <Text style={styles.stayBtnText}>Ở lại</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.confirmLogoutBtn}
                onPress={() => {
                  setShowLogoutDialog(false);
                  onLogout();
                }}
              >
                <Text style={styles.confirmLogoutBtnText}>Đăng xuất</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {/* MODAL CHỌN TỈNH / THÀNH PHỐ & PHƯỜNG / XÃ SAU SÁP NHẬP */}
      <Modal
        visible={pickerMode !== null}
        transparent
        animationType="slide"
        onRequestClose={() => setPickerMode(null)}
      >
        <View style={styles.pickerBackdrop}>
          <Pressable
            style={{ flex: 1 }}
            onPress={() => setPickerMode(null)}
          />
          <View style={styles.pickerSheet}>
            <View style={styles.modalHandle} />

            <View style={styles.pickerHeader}>
              <View style={{ flex: 1, gap: 2 }}>
                <Text style={styles.pickerTitle}>
                  {pickerMode === 'province'
                    ? 'Chọn Tỉnh / Thành phố'
                    : `Chọn Phường / Xã (${editProvince})`}
                </Text>
                <Text style={styles.pickerSubtitle}>
                  {pickerMode === 'province'
                    ? 'Danh sách 34 Tỉnh / Thành phố sau sáp nhập'
                    : `Danh sách Phường / Xã mới trực thuộc ${editProvince}`}
                </Text>
              </View>
              <TouchableOpacity
                style={styles.pickerCloseBtn}
                onPress={() => setPickerMode(null)}
              >
                <Ionicons name="close" size={20} color="#475569" />
              </TouchableOpacity>
            </View>

            <View style={styles.pickerStepTabs}>
              <TouchableOpacity
                style={[
                  styles.pickerStepTab,
                  pickerMode === 'province' && styles.pickerStepTabActive,
                ]}
                onPress={() => {
                  setPickerSearch('');
                  setPickerMode('province');
                }}
              >
                <Text
                  style={[
                    styles.pickerStepTabText,
                    pickerMode === 'province' && styles.pickerStepTabTextActive,
                  ]}
                  numberOfLines={1}
                >
                  1. {editProvince || 'Tỉnh / Thành phố'}
                </Text>
              </TouchableOpacity>
              <Ionicons name="chevron-forward" size={14} color="#cbd5e1" />
              <TouchableOpacity
                style={[
                  styles.pickerStepTab,
                  pickerMode === 'ward' && styles.pickerStepTabActive,
                  !editProvince && { opacity: 0.5 },
                ]}
                disabled={!editProvince}
                onPress={() => {
                  if (!editProvince) return;
                  setPickerSearch('');
                  setPickerMode('ward');
                }}
              >
                <Text
                  style={[
                    styles.pickerStepTabText,
                    pickerMode === 'ward' && styles.pickerStepTabTextActive,
                  ]}
                  numberOfLines={1}
                >
                  2. {editWard || 'Phường / Xã'}
                </Text>
              </TouchableOpacity>
            </View>

            <View style={styles.pickerSearchBox}>
              <Ionicons name="search-outline" size={16} color="#64748b" />
              <TextInput
                style={styles.pickerSearchInput}
                placeholder={
                  pickerMode === 'province'
                    ? 'Tìm Tỉnh / Thành phố...'
                    : `Tìm Phường / Xã thuộc ${editProvince}...`
                }
                placeholderTextColor="#94a3b8"
                value={pickerSearch}
                onChangeText={setPickerSearch}
                autoCorrect={false}
              />
              {pickerSearch.length > 0 ? (
                <TouchableOpacity onPress={() => setPickerSearch('')}>
                  <Ionicons name="close-circle" size={18} color="#94a3b8" />
                </TouchableOpacity>
              ) : null}
            </View>

            {pickerMode === 'province' ? (
              <FlatList
                data={filteredProvinces}
                keyExtractor={(item) => String(item.code)}
                keyboardShouldPersistTaps="handled"
                showsVerticalScrollIndicator={false}
                contentContainerStyle={{ paddingBottom: 20, gap: 7 }}
                renderItem={({ item }) => {
                  const isSelected =
                    selectedProvinceObj?.code === item.code ||
                    editProvince.trim().toLowerCase() === item.name.toLowerCase();
                  return (
                    <TouchableOpacity
                      style={[
                        styles.pickerOptionItem,
                        isSelected && styles.pickerOptionItemActive,
                      ]}
                      onPress={() => handleSelectProvince(item, true)}
                    >
                      <View style={{ flex: 1 }}>
                        <Text
                          style={[
                            styles.pickerOptionTitle,
                            isSelected && styles.pickerOptionTitleActive,
                          ]}
                        >
                          {item.name}
                        </Text>
                        {item.mergedFrom ? (
                          <Text style={styles.pickerOptionSub}>{item.mergedFrom}</Text>
                        ) : null}
                      </View>
                      <Ionicons
                        name={isSelected ? 'checkmark-circle' : 'chevron-forward'}
                        size={18}
                        color={isSelected ? '#ea580c' : '#cbd5e1'}
                      />
                    </TouchableOpacity>
                  );
                }}
              />
            ) : (
              <FlatList
                data={filteredWards}
                keyExtractor={(item, idx) => `${item}-${idx}`}
                keyboardShouldPersistTaps="handled"
                showsVerticalScrollIndicator={false}
                contentContainerStyle={{ paddingBottom: 20, gap: 7 }}
                ListHeaderComponent={
                  loadingWards ? (
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 6 }}>
                      <ActivityIndicator size="small" color="#ea580c" />
                      <Text style={{ fontSize: 12, color: '#ea580c' }}>
                        Đang đồng bộ danh sách Phường/Xã...
                      </Text>
                    </View>
                  ) : undefined
                }
                renderItem={({ item }) => {
                  const isSelected = editWard.trim().toLowerCase() === item.toLowerCase();
                  return (
                    <TouchableOpacity
                      style={[
                        styles.pickerOptionItem,
                        isSelected && styles.pickerOptionItemActive,
                      ]}
                      onPress={() => handleSelectWard(item)}
                    >
                      <Text
                        style={[
                          styles.pickerOptionTitle,
                          { flex: 1 },
                          isSelected && styles.pickerOptionTitleActive,
                        ]}
                      >
                        {item}
                      </Text>
                      {isSelected ? (
                        <Ionicons name="checkmark-circle" size={18} color="#16a34a" />
                      ) : null}
                    </TouchableOpacity>
                  );
                }}
                ListEmptyComponent={
                  <View style={{ alignItems: 'center', paddingVertical: 24, gap: 8 }}>
                    <Text style={{ fontSize: 12.5, color: '#64748b' }}>
                      Không tìm thấy "{pickerSearch.trim()}".
                    </Text>
                    {pickerSearch.trim().length >= 2 ? (
                      <TouchableOpacity
                        style={{
                          backgroundColor: '#ea580c',
                          paddingHorizontal: 14,
                          paddingVertical: 8,
                          borderRadius: 10,
                        }}
                        onPress={() => handleSelectWard(pickerSearch.trim())}
                      >
                        <Text style={{ color: '#fff', fontSize: 12, fontWeight: '700' }}>
                          Sử dụng "{pickerSearch.trim()}"
                        </Text>
                      </TouchableOpacity>
                    ) : null}
                  </View>
                }
              />
            )}
          </View>
        </View>
      </Modal>

      {/* MODAL 1: CÀI ĐẶT THÔNG BÁO ĐẨY (PUSH NOTIFICATIONS) */}
      <Modal
        visible={settingModal === 'push'}
        transparent
        animationType="slide"
        onRequestClose={() => setSettingModal(null)}
      >
        <View style={styles.pickerBackdrop}>
          <Pressable style={{ flex: 1 }} onPress={() => setSettingModal(null)} />
          <View style={[styles.pickerSheet, { minHeight: 'auto' }]}>
            <View style={styles.modalHandle} />
            <View style={styles.pickerHeader}>
              <View style={{ flex: 1, gap: 2 }}>
                <Text style={styles.pickerTitle}>Cài đặt Thông báo đẩy</Text>
                <Text style={styles.pickerSubtitle}>
                  Nhận thông báo tức thời trên màn hình khoá ngay cả khi đóng ứng dụng
                </Text>
              </View>
              <TouchableOpacity
                style={styles.pickerCloseBtn}
                onPress={() => setSettingModal(null)}
              >
                <Ionicons name="close" size={20} color="#475569" />
              </TouchableOpacity>
            </View>

            <View style={styles.settingExplainBox}>
              <Ionicons name="information-circle" size={18} color="#ea580c" />
              <Text style={styles.settingExplainText}>
                Thông báo đẩy (Push Notification) giúp điện thoại tự động báo tin khi hồ sơ phản ánh của bạn được cơ quan chức năng duyệt, điều phối xử lý hoặc hoàn thành nghiệm thu.
              </Text>
            </View>

            <View style={{ gap: 10, marginTop: 10, marginBottom: 16 }}>
              <View style={styles.pushOptionCard}>
                <View style={{ flex: 1, paddingRight: 10 }}>
                  <Text style={styles.pushOptionTitle}>Bật thông báo đẩy toàn hệ thống</Text>
                  <Text style={styles.pushOptionSub}>
                    Công tắc tổng cho phép CityFix gửi thông báo về thiết bị
                  </Text>
                </View>
                <Switch
                  value={pushEnabled}
                  onValueChange={handleTogglePushMain}
                  trackColor={{ false: '#cbd5e1', true: '#fdba74' }}
                  thumbColor={pushEnabled ? '#ea580c' : '#f8fafc'}
                />
              </View>

              <View style={[styles.pushOptionCard, !pushEnabled && { opacity: 0.5 }]}>
                <View style={{ flex: 1, paddingRight: 10 }}>
                  <Text style={styles.pushOptionTitle}>Cập nhật tiến độ hồ sơ của tôi</Text>
                  <Text style={styles.pushOptionSub}>
                    Khi báo cáo được tiếp nhận, phân công đội kỹ thuật hoặc hoàn thành xử lý
                  </Text>
                </View>
                <Switch
                  disabled={!pushEnabled}
                  value={pushStatusAlert}
                  onValueChange={async (v) => {
                    setPushStatusAlert(v);
                    try {
                      await AsyncStorage.setItem('@cityfix_push_status', String(v));
                    } catch {}
                  }}
                  trackColor={{ false: '#cbd5e1', true: '#fdba74' }}
                  thumbColor={pushStatusAlert ? '#ea580c' : '#f8fafc'}
                />
              </View>

              <View style={[styles.pushOptionCard, !pushEnabled && { opacity: 0.5 }]}>
                <View style={{ flex: 1, paddingRight: 10 }}>
                  <Text style={styles.pushOptionTitle}>Cảnh báo sự cố Khẩn cấp (SOS) lân cận</Text>
                  <Text style={styles.pushOptionSub}>
                    Cảnh báo nguy hiểm tính mạng (cây đổ, chập điện, sạt lở) tại khu vực của bạn
                  </Text>
                </View>
                <Switch
                  disabled={!pushEnabled}
                  value={pushSosAlert}
                  onValueChange={async (v) => {
                    setPushSosAlert(v);
                    try {
                      await AsyncStorage.setItem('@cityfix_push_sos', String(v));
                    } catch {}
                  }}
                  trackColor={{ false: '#cbd5e1', true: '#fdba74' }}
                  thumbColor={pushSosAlert ? '#ea580c' : '#f8fafc'}
                />
              </View>
            </View>

            <TouchableOpacity
              style={styles.modalPrimaryDoneBtn}
              onPress={() => setSettingModal(null)}
            >
              <Text style={styles.modalPrimaryDoneText}>Đã hiểu & Lưu cài đặt</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>

      {/* MODAL 2: ĐIỀU KHOẢN SỬ DỤNG & CHÍNH SÁCH BẢO MẬT */}
      <Modal
        visible={settingModal === 'terms'}
        transparent
        animationType="slide"
        onRequestClose={() => setSettingModal(null)}
      >
        <View style={styles.pickerBackdrop}>
          <Pressable style={{ flex: 1 }} onPress={() => setSettingModal(null)} />
          <View style={[styles.pickerSheet, { maxHeight: '86%', minHeight: '68%' }]}>
            <View style={styles.modalHandle} />
            <View style={styles.pickerHeader}>
              <View style={{ flex: 1, gap: 2 }}>
                <Text style={styles.pickerTitle}>Điều khoản sử dụng & Bảo mật</Text>
                <Text style={styles.pickerSubtitle}>
                  Hệ thống Phản ánh Hiện trường Đô thị Thông minh CityFix • v2.5
                </Text>
              </View>
              <TouchableOpacity
                style={styles.pickerCloseBtn}
                onPress={() => setSettingModal(null)}
              >
                <Ionicons name="close" size={20} color="#475569" />
              </TouchableOpacity>
            </View>

            <ScrollView
              showsVerticalScrollIndicator={false}
              contentContainerStyle={{ paddingBottom: 20, gap: 12 }}
            >
              <View style={styles.termsSectionCard}>
                <View style={styles.termsSectionHeader}>
                  <Ionicons name="shield-checkmark-outline" size={17} color="#ea580c" />
                  <Text style={styles.termsSectionTitle}>
                    1. Quy định chung khi gửi phản ánh hiện trường
                  </Text>
                </View>
                <Text style={styles.termsSectionBody}>
                  • Người dân cam kết cung cấp thông tin, hình ảnh thực tế và vị trí chính xác tại hiện trường sự cố đô thị (ổ gà, ngập nước, chiếu sáng, cây xanh, rác thải...).{'\n'}
                  • Nghiêm cấm việc đăng tải hình ảnh giả mạo, nội dung vi phạm pháp luật, xúc phạm cá nhân/tổ chức hoặc cố tình spam hệ thống.
                </Text>
              </View>

              <View style={styles.termsSectionCard}>
                <View style={styles.termsSectionHeader}>
                  <Ionicons name="warning-outline" size={17} color="#dc2626" />
                  <Text style={styles.termsSectionTitle}>
                    2. Quy định sử dụng tính năng Khẩn cấp (SOS)
                  </Text>
                </View>
                <Text style={styles.termsSectionBody}>
                  • Luồng báo cáo Khẩn cấp (SOS) chỉ dành riêng cho các sự cố đe dọa trực tiếp đến tính mạng và an toàn công cộng (cây gãy đổ chắn đường, rò rỉ/chập cháy điện, hố sụt lún sâu nguy hiểm).{'\n'}
                  • Mọi hành vi báo cáo SOS sai sự thật nhiều lần sẽ bị hệ thống tạm khóa quyền tạo báo cáo để bảo vệ nguồn lực ứng cứu khẩn cấp của đô thị.
                </Text>
              </View>

              <View style={styles.termsSectionCard}>
                <View style={styles.termsSectionHeader}>
                  <Ionicons name="time-outline" size={17} color="#2563eb" />
                  <Text style={styles.termsSectionTitle}>
                    3. Cam kết Thời gian xử lý (SLA) & Nghiệm thu
                  </Text>
                </View>
                <Text style={styles.termsSectionBody}>
                  • Mỗi danh mục sự cố được gắn hạn mức thời gian xử lý (SLA) cụ thể theo mức độ ưu tiên (Thấp, Trung bình, Cao, Khẩn cấp).{'\n'}
                  • Khi đơn vị kỹ thuật hoàn tất xử lý tại hiện trường, nhân viên bắt buộc tải lên hình ảnh nghiệm thu thực tế để người dân giám sát và đánh giá chất lượng.
                </Text>
              </View>

              <View style={styles.termsSectionCard}>
                <View style={styles.termsSectionHeader}>
                  <Ionicons name="lock-closed-outline" size={17} color="#16a34a" />
                  <Text style={styles.termsSectionTitle}>
                    4. Bảo mật Dữ liệu cá nhân & Chế độ Ẩn danh
                  </Text>
                </View>
                <Text style={styles.termsSectionBody}>
                  • Tuân thủ Nghị định 13/2023/NĐ-CP về Bảo vệ dữ liệu cá nhân: Số điện thoại, Email và tọa độ GPS của bạn chỉ phục vụ mục đích xác thực tài khoản (Firebase OTP) và định vị xử lý sự cố.{'\n'}
                  • Khi bật chế độ "Báo cáo ẩn danh", họ tên và số điện thoại của bạn sẽ được ẩn hoàn toàn trên Bản đồ giám sát và Hoạt động cộng đồng.
                </Text>
              </View>

              <View style={styles.termsSectionCard}>
                <View style={styles.termsSectionHeader}>
                  <Ionicons name="people-outline" size={17} color="#9333ea" />
                  <Text style={styles.termsSectionTitle}>
                    5. Quyền Theo dõi sự cố & Giám sát cộng đồng
                  </Text>
                </View>
                <Text style={styles.termsSectionBody}>
                  • Công dân có quyền xem các sự cố đang xử lý trên bản đồ khu vực và bấm "Theo dõi" các sự cố nghiêm trọng để nhận cập nhật tiến độ và giúp cơ quan quản lý ưu tiên nguồn lực khắc phục sớm.
                </Text>
              </View>
            </ScrollView>

            <TouchableOpacity
              style={styles.modalPrimaryDoneBtn}
              onPress={() => setSettingModal(null)}
            >
              <Text style={styles.modalPrimaryDoneText}>Tôi đã đọc và đồng ý</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>

      {/* MODAL 3: CẬP NHẬT SỐ ĐIỆN THOẠI QUA XÁC THỰC OTP FIREBASE (PUT /api/v1/profile/phone) */}
      <Modal
        visible={phoneModalVisible}
        transparent
        animationType="slide"
        onRequestClose={() => {
          Keyboard.dismiss();
          if (!verifyingPhoneOtp) setPhoneModalVisible(false);
        }}
      >
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
          style={styles.pickerBackdrop}
        >
          <Pressable
            style={{ flex: 1 }}
            onPress={() => {
              Keyboard.dismiss();
              if (!verifyingPhoneOtp) setPhoneModalVisible(false);
            }}
          />
          <View
            style={[
              styles.pickerSheet,
              {
                maxHeight: '92%',
                minHeight: 'auto',
                marginBottom: Platform.OS === 'android' && keyboardHeight > 0 ? keyboardHeight : 0,
              },
            ]}
          >
            <View style={styles.modalHandle} />

            <View style={styles.pickerHeader}>
              <View style={{ flex: 1, gap: 2 }}>
                <Text style={styles.pickerTitle}>Cập nhật số điện thoại mới</Text>
                <Text style={styles.pickerSubtitle}>
                  {phoneStep === 'input'
                    ? 'Bước 1/3 · Nhập số điện thoại mới cần thay đổi'
                    : phoneStep === 'recaptcha'
                    ? `Bước 2/3 · Xác minh bảo mật để gửi OTP tới ${newPhonePretty}`
                    : `Bước 3/3 · Nhập mã OTP 6 số gửi tới ${newPhonePretty}`}
                </Text>
              </View>
              <TouchableOpacity
                style={styles.pickerCloseBtn}
                disabled={verifyingPhoneOtp}
                onPress={() => setPhoneModalVisible(false)}
              >
                <Ionicons name="close" size={20} color="#475569" />
              </TouchableOpacity>
            </View>

            <ScrollView
              keyboardShouldPersistTaps="handled"
              showsVerticalScrollIndicator={false}
              contentContainerStyle={{ paddingBottom: 16, gap: 12 }}
            >
              {/* Số điện thoại hiện tại */}
              <View
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  backgroundColor: '#f8fafc',
                  borderWidth: 1,
                  borderColor: '#e2e8f0',
                  borderRadius: 12,
                  paddingHorizontal: 12,
                  paddingVertical: 10,
                }}
              >
                <Text style={{ fontSize: 12, color: '#64748b', fontWeight: '600' }}>
                  Số điện thoại hiện tại:
                </Text>
                <Text style={{ fontSize: 13, color: '#0f172a', fontWeight: '800' }}>
                  {authUser?.phone ? formatPhoneDisplay(authUser.phone) : 'Chưa cập nhật'}
                </Text>
              </View>

              {/* BƯỚC 1: NHẬP SỐ ĐIỆN THOẠI MỚI & BẤM XÁC NHẬN */}
              {phoneStep === 'input' ? (
                <View style={{ gap: 10 }}>
                  <Text
                    style={{
                      fontSize: 11,
                      fontWeight: '800',
                      color: '#475569',
                      letterSpacing: 0.6,
                    }}
                  >
                    SỐ ĐIỆN THOẠI MỚI *
                  </Text>
                  <View
                    style={{
                      flexDirection: 'row',
                      alignItems: 'center',
                      backgroundColor: '#ffffff',
                      borderWidth: 1.5,
                      borderColor: isNewPhoneValid ? '#16a34a' : '#fdba74',
                      borderRadius: 12,
                      paddingHorizontal: 12,
                      height: 46,
                      gap: 8,
                    }}
                  >
                    <Ionicons name="call-outline" size={18} color="#ea580c" />
                    <TextInput
                      style={{
                        flex: 1,
                        fontSize: 14,
                        fontWeight: '700',
                        color: '#0f172a',
                        paddingVertical: 0,
                      }}
                      placeholder="VD: 0912345678"
                      placeholderTextColor="#94a3b8"
                      keyboardType="phone-pad"
                      value={newPhoneInput}
                      maxLength={11}
                      onChangeText={(v) => {
                        const digits = v.replace(/\D/g, '');
                        setNewPhoneInput(digits);
                        if (phoneError) setPhoneError('');
                      }}
                    />
                    {isNewPhoneValid ? (
                      <Ionicons name="checkmark-circle" size={18} color="#16a34a" />
                    ) : null}
                  </View>

                  {cleanNewPhone.length >= 10 &&
                  cleanNewPhone === (authUser?.phone || '').replace(/[\s-]/g, '') ? (
                    <Text style={{ fontSize: 11.5, color: '#dc2626', fontWeight: '600' }}>
                      Số điện thoại mới trùng với số hiện tại của bạn. Vui lòng nhập số khác.
                    </Text>
                  ) : (
                    <Text style={{ fontSize: 11.5, color: '#64748b', lineHeight: 16 }}>
                      Nhập số điện thoại mới rồi bấm nút "Xác nhận số điện thoại" bên dưới để tiếp tục.
                    </Text>
                  )}

                  <TouchableOpacity
                    style={[
                      styles.modalPrimaryDoneBtn,
                      !isNewPhoneValid && { opacity: 0.55 },
                    ]}
                    disabled={!isNewPhoneValid}
                    onPress={handleConfirmNewPhone}
                    activeOpacity={0.85}
                  >
                    <Text style={styles.modalPrimaryDoneText}>
                      Xác nhận số điện thoại
                    </Text>
                  </TouchableOpacity>
                </View>
              ) : null}

              {/* BƯỚC 2: KHUNG RECAPTCHA FIREBASE (Hiển thị sau khi người dùng đã bấm Xác nhận SĐT, ẩn ở bước 3 để giữ kết nối) */}
              {phoneStep === 'recaptcha' || phoneStep === 'otp' ? (
                <View
                  style={
                    phoneStep === 'otp'
                      ? { height: 1, width: 1, opacity: 0, overflow: 'hidden' }
                      : {
                          backgroundColor: '#fff7ed',
                          borderWidth: 1,
                          borderColor: '#fed7aa',
                          borderRadius: 14,
                          padding: 10,
                          gap: 8,
                        }
                  }
                >
                  <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 6 }}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flex: 1 }}>
                      <Ionicons name="shield-checkmark-outline" size={16} color="#ea580c" />
                      <Text style={{ fontSize: 12, fontWeight: '700', color: '#9a3412', flex: 1 }}>
                        Tích xác minh để gửi OTP đến {newPhonePretty}
                      </Text>
                    </View>
                    <TouchableOpacity
                      onPress={() => {
                        setPhoneError('');
                        setPhoneStep('input');
                      }}
                    >
                      <Text style={{ fontSize: 11.5, fontWeight: '700', color: '#ea580c' }}>
                        Sửa SĐT
                      </Text>
                    </TouchableOpacity>
                  </View>

                  {Platform.OS === 'web' ? (
                    <View style={{ minHeight: 86, alignItems: 'center', justifyContent: 'center' }}>
                      <View nativeID="profile-phone-web-recaptcha" />
                    </View>
                  ) : (
                    <View
                      style={{
                        height: 145,
                        borderRadius: 10,
                        overflow: 'hidden',
                        backgroundColor: '#ffffff',
                      }}
                    >
                      <WebViewComponent
                        key={`phone-wv-${phoneWebViewKey}-${newPhoneE164}`}
                        ref={phoneWebViewRef}
                        originWhitelist={['*']}
                        source={{
                          html: buildChangePhoneFirebaseHtml(newPhoneE164),
                          baseUrl: `https://${FIREBASE_CONFIG.authDomain}`,
                        }}
                        onMessage={handlePhoneWebViewMessage}
                        javaScriptEnabled
                        domStorageEnabled
                        thirdPartyCookiesEnabled
                        sharedCookiesEnabled
                        scrollEnabled={false}
                        style={{ flex: 1, backgroundColor: 'transparent' }}
                      />
                    </View>
                  )}

                  {sendingPhoneOtp ? (
                    <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, paddingVertical: 4 }}>
                      <ActivityIndicator size="small" color="#ea580c" />
                      <Text style={{ fontSize: 12, color: '#ea580c', fontWeight: '600' }}>
                        Đang gửi mã OTP qua SMS đến {newPhonePretty}...
                      </Text>
                    </View>
                  ) : null}
                </View>
              ) : null}

              {/* Bước 2: Nhập mã OTP 6 chữ số */}
              {phoneStep === 'otp' ? (
                <View style={{ gap: 12 }}>
                  <View
                    style={{
                      flexDirection: 'row',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      backgroundColor: '#f0fdf4',
                      borderWidth: 1,
                      borderColor: '#bbf7d0',
                      borderRadius: 10,
                      paddingHorizontal: 12,
                      paddingVertical: 8,
                    }}
                  >
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flex: 1 }}>
                      <Ionicons name="checkmark-circle" size={16} color="#16a34a" />
                      <Text style={{ fontSize: 12, color: '#166534', fontWeight: '600', flex: 1 }}>
                        Đã gửi OTP tới {newPhonePretty}
                      </Text>
                    </View>
                    <TouchableOpacity
                      onPress={() => {
                        setPhoneOtp('');
                        setPhoneError('');
                        setPhoneStep('input');
                        setPhoneWebViewKey((k) => k + 1);
                      }}
                    >
                      <Text style={{ fontSize: 11.5, fontWeight: '700', color: '#ea580c' }}>
                        Đổi số khác
                      </Text>
                    </TouchableOpacity>
                  </View>

                  <TouchableOpacity
                    activeOpacity={1}
                    onPress={() => phoneOtpInputRef.current?.focus()}
                    style={{
                      flexDirection: 'row',
                      justifyContent: 'space-between',
                      gap: 6,
                      position: 'relative',
                    }}
                  >
                    {[0, 1, 2, 3, 4, 5].map((idx) => {
                      const char = phoneOtp[idx] || '';
                      const isCurrent =
                        phoneOtpFocused &&
                        (phoneOtp.length === idx || (phoneOtp.length === 6 && idx === 5));
                      const isFilled = Boolean(char);
                      return (
                        <View
                          key={idx}
                          style={{
                            flex: 1,
                            height: 48,
                            borderRadius: 10,
                            borderWidth: isCurrent || isFilled ? 1.5 : 1,
                            borderColor: phoneError
                              ? '#dc2626'
                              : isCurrent
                              ? '#ea580c'
                              : isFilled
                              ? '#fdba74'
                              : '#cbd5e1',
                            backgroundColor: isFilled ? '#fff7ed' : '#f8fafc',
                            alignItems: 'center',
                            justifyContent: 'center',
                          }}
                        >
                          <Text
                            style={{
                              fontSize: 18,
                              fontWeight: '800',
                              color: '#0f172a',
                            }}
                          >
                            {char}
                          </Text>
                        </View>
                      );
                    })}

                    <TextInput
                      ref={phoneOtpInputRef}
                      style={{
                        position: 'absolute',
                        width: '100%',
                        height: '100%',
                        opacity: 0,
                      }}
                      value={phoneOtp}
                      onChangeText={handlePhoneOtpChange}
                      onFocus={() => setPhoneOtpFocused(true)}
                      onBlur={() => setPhoneOtpFocused(false)}
                      keyboardType="number-pad"
                      maxLength={6}
                      textContentType="oneTimeCode"
                      autoComplete="sms-otp"
                    />
                  </TouchableOpacity>

                  <TouchableOpacity
                    style={[
                      styles.modalPrimaryDoneBtn,
                      (phoneOtp.length < 6 || verifyingPhoneOtp) && { opacity: 0.55 },
                    ]}
                    disabled={phoneOtp.length < 6 || verifyingPhoneOtp}
                    onPress={() => handleVerifyPhoneOtp()}
                  >
                    {verifyingPhoneOtp ? (
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                        <ActivityIndicator size="small" color="#ffffff" />
                        <Text style={styles.modalPrimaryDoneText}>
                          Đang xác thực & cập nhật SĐT...
                        </Text>
                      </View>
                    ) : (
                      <Text style={styles.modalPrimaryDoneText}>
                        Xác nhận OTP & Cập nhật SĐT
                      </Text>
                    )}
                  </TouchableOpacity>

                  <View style={{ alignItems: 'center', marginTop: 2 }}>
                    {phoneCountdown > 0 ? (
                      <Text style={{ fontSize: 12, color: '#64748b' }}>
                        Gửi lại mã OTP sau{' '}
                        <Text style={{ fontWeight: '700', color: '#ea580c' }}>
                          {phoneCountdown}s
                        </Text>
                      </Text>
                    ) : (
                      <TouchableOpacity
                        onPress={() => {
                          setPhoneOtp('');
                          setPhoneError('');
                          setPhoneStep('recaptcha');
                          setPhoneWebViewKey((k) => k + 1);
                        }}
                        style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}
                      >
                        <Ionicons name="refresh-outline" size={15} color="#ea580c" />
                        <Text style={{ fontSize: 12, fontWeight: '700', color: '#ea580c' }}>
                          Gửi lại mã OTP qua SMS
                        </Text>
                      </TouchableOpacity>
                    )}
                  </View>
                </View>
              ) : null}

              {/* Thông báo lỗi nếu có */}
              {phoneError ? (
                <View
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    gap: 8,
                    backgroundColor: '#fef2f2',
                    borderWidth: 1,
                    borderColor: '#fecaca',
                    borderRadius: 10,
                    padding: 10,
                  }}
                >
                  <Ionicons name="alert-circle" size={18} color="#dc2626" />
                  <Text style={{ fontSize: 12, color: '#b91c1c', fontWeight: '600', flex: 1 }}>
                    {phoneError}
                  </Text>
                </View>
              ) : null}
            </ScrollView>
          </View>
        </KeyboardAvoidingView>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#f8fafc',
  },
  topAccentBar: {
    height: 3,
    backgroundColor: '#f97316',
  },
  scrollArea: {
    flex: 1,
  },
  contentPadding: {
    paddingHorizontal: 20,
    paddingBottom: 24,
  },

  /* Hero Section */
  heroCard: {
    backgroundColor: '#ffffff',
    paddingHorizontal: 20,
    paddingTop: 20,
    paddingBottom: 16,
    borderBottomWidth: 1,
    borderBottomColor: '#f1f5f9',
    marginBottom: 16,
  },
  heroMain: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 16,
  },
  avatarBox: {
    width: 60,
    height: 60,
    borderRadius: 18,
    backgroundColor: '#f97316',
    justifyContent: 'center',
    alignItems: 'center',
    shadowColor: '#f97316',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.3,
    shadowRadius: 6,
    elevation: 4,
  },
  avatarText: {
    fontSize: 20,
    fontWeight: '800',
    color: '#ffffff',
  },
  heroInfo: {
    flex: 1,
  },
  userName: {
    fontSize: 20,
    fontWeight: '800',
    color: '#0f172a',
  },
  userPhone: {
    fontSize: 12,
    color: '#64748b',
    marginTop: 2,
  },
  userWard: {
    fontSize: 12,
    color: '#94a3b8',
  },

  /* Stats Grid */
  statsGrid: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 16,
  },
  statBox: {
    flex: 1,
    backgroundColor: '#f8fafc',
    borderWidth: 1,
    borderColor: '#e2e8f0',
    borderRadius: 12,
    paddingVertical: 10,
    alignItems: 'center',
  },
  statValue: {
    fontSize: 20,
    fontWeight: '800',
    color: '#ea580c',
  },
  statLabel: {
    fontSize: 9,
    color: '#64748b',
    marginTop: 2,
  },


  /* Section Card */
  sectionCard: {
    backgroundColor: '#ffffff',
    borderWidth: 1,
    borderColor: '#e2e8f0',
    borderRadius: 16,
    overflow: 'hidden',
    shadowColor: '#0f172a',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.03,
    shadowRadius: 6,
    elevation: 2,
  },
  cardHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: '#f1f5f9',
  },
  cardHeaderTitle: {
    fontSize: 10,
    fontWeight: '800',
    color: '#64748b',
    letterSpacing: 1.2,
  },
  editBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: 'rgba(249, 115, 22, 0.08)',
    borderWidth: 1,
    borderColor: 'rgba(249, 115, 22, 0.2)',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 8,
  },
  editBtnText: {
    fontSize: 10,
    fontWeight: '700',
    color: '#ea580c',
  },
  editActionRow: {
    flexDirection: 'row',
    gap: 6,
  },
  cancelBtn: {
    backgroundColor: '#f1f5f9',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 8,
  },
  cancelBtnText: {
    fontSize: 10,
    fontWeight: '700',
    color: '#64748b',
  },
  saveBtn: {
    backgroundColor: '#f97316',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 8,
  },
  saveBtnText: {
    fontSize: 10,
    fontWeight: '700',
    color: '#ffffff',
  },
  successBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#f0fdf4',
    borderBottomWidth: 1,
    borderBottomColor: '#bbf7d0',
    paddingHorizontal: 16,
    paddingVertical: 8,
  },
  successText: {
    fontSize: 11,
    fontWeight: '600',
    color: '#16a34a',
  },
  infoList: {},
  infoRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: '#f1f5f9',
  },
  infoLabel: {
    fontSize: 12,
    color: '#64748b',
    width: 108,
  },
  infoValue: {
    fontSize: 13,
    fontWeight: '600',
    color: '#0f172a',
    textAlign: 'right',
    flex: 1,
  },
  infoInput: {
    flex: 1,
    backgroundColor: '#f8fafc',
    borderWidth: 1,
    borderColor: '#e2e8f0',
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 4,
    fontSize: 13,
    color: '#0f172a',
    textAlign: 'right',
  },
  disabledInputWrapper: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
    backgroundColor: '#f1f5f9',
    borderWidth: 1,
    borderColor: '#e2e8f0',
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 5,
    gap: 6,
  },
  disabledInputText: {
    fontSize: 13,
    color: '#64748b',
    fontWeight: '500',
  },
  readOnlyBadge: {
    backgroundColor: '#e2e8f0',
    paddingHorizontal: 5,
    paddingVertical: 1,
    borderRadius: 4,
  },
  readOnlyBadgeText: {
    fontSize: 9,
    color: '#64748b',
    fontWeight: '600',
  },

  /* My Recent Tickets Header */
  sectionHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 8,
  },
  sectionHeaderTitle: {
    fontSize: 11,
    fontWeight: '800',
    color: '#0f172a',
    letterSpacing: 1.2,
  },
  seeAllBtn: {
    backgroundColor: '#f1f5f9',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 8,
  },
  seeAllText: {
    fontSize: 10,
    fontWeight: '700',
    color: '#ea580c',
  },

  /* Ticket Card */
  emptyReportsCard: {
    backgroundColor: '#ffffff',
    borderRadius: 14,
    padding: 20,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: '#e2e8f0',
    borderStyle: 'dashed',
    gap: 6,
  },
  emptyReportsTitle: {
    fontSize: 13,
    fontWeight: '700',
    color: '#334155',
  },
  emptyReportsSub: {
    fontSize: 11,
    color: '#64748b',
    textAlign: 'center',
    marginBottom: 8,
  },
  emptyCreateBtn: {
    backgroundColor: '#fff7ed',
    borderWidth: 1,
    borderColor: '#fdba74',
    paddingVertical: 8,
    paddingHorizontal: 16,
    borderRadius: 10,
  },
  emptyCreateBtnText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#ea580c',
  },
  ticketCard: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    backgroundColor: '#ffffff',
    borderWidth: 1,
    borderColor: '#e2e8f0',
    borderRadius: 14,
    padding: 12,
    shadowColor: '#0f172a',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.03,
    shadowRadius: 6,
    elevation: 2,
  },
  ticketLeft: {
    flex: 1,
    paddingRight: 8,
  },
  ticketId: {
    fontSize: 9,
    color: '#94a3b8',
    fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace',
  },
  ticketCategory: {
    fontSize: 12,
    fontWeight: '700',
    color: '#0f172a',
    marginTop: 2,
  },
  ticketTime: {
    fontSize: 9,
    color: '#94a3b8',
    marginTop: 2,
  },
  ticketRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  statusChip: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
    borderWidth: 1,
  },
  statusProcessing: {
    backgroundColor: 'rgba(249, 115, 22, 0.08)',
    borderColor: 'rgba(249, 115, 22, 0.25)',
  },
  statusDone: {
    backgroundColor: '#f0fdf4',
    borderColor: '#bbf7d0',
  },
  statusReceived: {
    backgroundColor: '#f8fafc',
    borderColor: '#e2e8f0',
  },
  statusChipText: {
    fontSize: 9,
    fontWeight: '800',
  },

  /* Settings List */
  settingsList: {},
  settingItem: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 14,
    borderBottomWidth: 1,
    borderBottomColor: '#f1f5f9',
  },
  settingLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  settingText: {
    fontSize: 13,
    color: '#334155',
  },

  /* Logout Button */
  logoutBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#fef2f2',
    borderWidth: 1,
    borderColor: '#fca5a5',
    borderRadius: 14,
    paddingVertical: 14,
    gap: 8,
    marginTop: 20,
  },
  logoutBtnText: {
    fontSize: 14,
    fontWeight: '700',
    color: '#dc2626',
    letterSpacing: 0.8,
  },

  /* Bottom Navigation */
  bottomTabBar: {
    flexDirection: 'row',
    justifyContent: 'space-around',
    borderTopWidth: 1,
    borderTopColor: '#f1f5f9',
    backgroundColor: '#ffffff',
    paddingTop: 8,
    paddingBottom: 20,
  },
  tabItem: {
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 16,
    position: 'relative',
  },
  tabActiveBar: {
    position: 'absolute',
    top: -8,
    width: 24,
    height: 3,
    borderRadius: 2,
    backgroundColor: '#f97316',
  },
  tabLabel: {
    fontSize: 9,
    fontWeight: '600',
    color: '#94a3b8',
  },
  tabLabelActive: {
    color: '#ea580c',
    fontWeight: '700',
  },

  /* Modal Logout Sheet */
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.5)',
    justifyContent: 'flex-end',
  },
  modalContent: {
    backgroundColor: '#ffffff',
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    paddingHorizontal: 20,
    paddingTop: 12,
    paddingBottom: 32,
    gap: 16,
  },
  modalHandle: {
    width: 36,
    height: 4,
    borderRadius: 2,
    backgroundColor: '#cbd5e1',
    alignSelf: 'center',
    marginBottom: 8,
  },
  modalHeaderRow: {
    flexDirection: 'row',
    gap: 12,
    alignItems: 'flex-start',
  },
  modalIconBox: {
    width: 40,
    height: 40,
    borderRadius: 12,
    backgroundColor: '#fef2f2',
    justifyContent: 'center',
    alignItems: 'center',
  },
  modalTitle: {
    fontSize: 18,
    fontWeight: '800',
    color: '#0f172a',
  },
  modalSubText: {
    fontSize: 12,
    color: '#64748b',
    marginTop: 4,
    lineHeight: 18,
  },
  modalActions: {
    gap: 8,
    marginTop: 4,
  },
  stayBtn: {
    backgroundColor: '#f97316',
    borderRadius: 14,
    paddingVertical: 14,
    alignItems: 'center',
    shadowColor: '#f97316',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.25,
    shadowRadius: 8,
    elevation: 4,
  },
  stayBtnText: {
    fontSize: 15,
    fontWeight: '700',
    color: '#ffffff',
  },
  confirmLogoutBtn: {
    backgroundColor: '#fef2f2',
    borderWidth: 1,
    borderColor: '#fca5a5',
    borderRadius: 14,
    paddingVertical: 14,
    alignItems: 'center',
  },
  confirmLogoutBtnText: {
    fontSize: 14,
    fontWeight: '700',
    color: '#dc2626',
  },
  selectorBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#fff7ed',
    borderWidth: 1,
    borderColor: '#fdba74',
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 7,
    gap: 6,
  },
  selectorBtnText: {
    flex: 1,
    fontSize: 13,
    fontWeight: '600',
    color: '#0f172a',
    textAlign: 'right',
  },
  selectorPlaceholderText: {
    color: '#94a3b8',
    fontWeight: '500',
  },
  pickerBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.55)',
    justifyContent: 'flex-end',
  },
  pickerSheet: {
    backgroundColor: '#ffffff',
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    maxHeight: '80%',
    minHeight: '55%',
    paddingHorizontal: 18,
    paddingTop: 10,
    paddingBottom: Platform.OS === 'ios' ? 28 : 18,
  },
  pickerHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 10,
    gap: 10,
  },
  pickerTitle: {
    fontSize: 16,
    fontWeight: '800',
    color: '#0f172a',
  },
  pickerSubtitle: {
    fontSize: 11.5,
    color: '#64748b',
  },
  pickerCloseBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: '#f1f5f9',
    justifyContent: 'center',
    alignItems: 'center',
  },
  pickerStepTabs: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#f8fafc',
    borderRadius: 10,
    padding: 4,
    borderWidth: 1,
    borderColor: '#e2e8f0',
    marginBottom: 10,
    gap: 6,
  },
  pickerStepTab: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: 6,
    paddingHorizontal: 8,
    borderRadius: 8,
  },
  pickerStepTabActive: {
    backgroundColor: '#ffffff',
    borderWidth: 1,
    borderColor: '#fed7aa',
  },
  pickerStepTabText: {
    fontSize: 12,
    fontWeight: '600',
    color: '#64748b',
  },
  pickerStepTabTextActive: {
    color: '#ea580c',
    fontWeight: '800',
  },
  pickerSearchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#f8fafc',
    borderWidth: 1,
    borderColor: '#e2e8f0',
    borderRadius: 12,
    paddingHorizontal: 12,
    height: 42,
    marginBottom: 10,
    gap: 8,
  },
  pickerSearchInput: {
    flex: 1,
    fontSize: 13,
    color: '#0f172a',
    paddingVertical: 0,
  },
  pickerOptionItem: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 11,
    paddingHorizontal: 12,
    borderRadius: 12,
    backgroundColor: '#f8fafc',
    borderWidth: 1,
    borderColor: '#e2e8f0',
    gap: 8,
  },
  pickerOptionItemActive: {
    backgroundColor: '#fff7ed',
    borderColor: '#fdba74',
  },
  pickerOptionTitle: {
    fontSize: 13.5,
    fontWeight: '700',
    color: '#0f172a',
  },
  pickerOptionTitleActive: {
    color: '#ea580c',
    fontWeight: '800',
  },
  pickerOptionSub: {
    fontSize: 11,
    color: '#64748b',
    marginTop: 2,
  },
  settingIconBox: {
    width: 36,
    height: 36,
    borderRadius: 10,
    justifyContent: 'center',
    alignItems: 'center',
  },
  settingSubText: {
    fontSize: 11,
    color: '#94a3b8',
    marginTop: 2,
  },
  langValueBadge: {
    backgroundColor: '#eff6ff',
    borderWidth: 1,
    borderColor: '#bfdbfe',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 8,
  },
  langValueBadgeText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#1d4ed8',
  },
  settingExplainBox: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    backgroundColor: '#fff7ed',
    borderWidth: 1,
    borderColor: '#fed7aa',
    borderRadius: 12,
    padding: 12,
  },
  settingExplainText: {
    flex: 1,
    fontSize: 12,
    color: '#9a3412',
    lineHeight: 18,
  },
  pushOptionCard: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#f8fafc',
    borderWidth: 1,
    borderColor: '#e2e8f0',
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 12,
  },
  pushOptionTitle: {
    fontSize: 13,
    fontWeight: '700',
    color: '#0f172a',
  },
  pushOptionSub: {
    fontSize: 11,
    color: '#64748b',
    marginTop: 2,
    lineHeight: 15,
  },
  modalPrimaryDoneBtn: {
    backgroundColor: '#ea580c',
    borderRadius: 12,
    paddingVertical: 13,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 4,
  },
  modalPrimaryDoneText: {
    color: '#ffffff',
    fontSize: 14,
    fontWeight: '700',
  },
  termsSectionCard: {
    backgroundColor: '#f8fafc',
    borderWidth: 1,
    borderColor: '#e2e8f0',
    borderRadius: 12,
    padding: 12,
    gap: 6,
  },
  termsSectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  termsSectionTitle: {
    flex: 1,
    fontSize: 13,
    fontWeight: '800',
    color: '#0f172a',
  },
  termsSectionBody: {
    fontSize: 12,
    color: '#475569',
    lineHeight: 18,
  },
});
