import { useState, useEffect, useRef } from 'react';
import cityfixLogo from '../assets/cityfix-logo.png';
import registerBackground from '../assets/register-city-background.jpg';
import {
  login,
  logout,
  clearTokens,
  decodeJwt,
  ApiError,
  getProfile,
  resetPassword,
  validateStrongPassword,
  getPasswordRuleChecks,
  resolveAllowedWebRole,
  WEB_ROLE_DENIED_MESSAGE,
} from '../services';
import { setDocumentTitle } from '../components/PageHeader';
import {
  loadFirebaseSdk,
  formatPhoneNumberE164,
  formatPhoneDisplay,
  mapFirebaseError,
} from '../constants/firebaseConfig';

interface Props {
  onLogin: (
    email: string,
    role: 'STAFF' | 'MANAGER' | 'ADMIN',
    userId: string
  ) => void;
  onGoRegister: () => void;
}

async function tryGetBrowserCoordsIfGranted(): Promise<{
  latitude: number;
  longitude: number;
} | null> {
  if (typeof navigator === 'undefined' || !navigator.geolocation) return null;
  try {
    if (navigator.permissions?.query) {
      const perm = await navigator.permissions.query({
        name: 'geolocation' as PermissionName,
      });
      if (perm.state !== 'granted') return null;
    } else {
      return null;
    }
    return await new Promise((resolve) => {
      const timer = window.setTimeout(() => resolve(null), 1500);
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          window.clearTimeout(timer);
          const { latitude, longitude } = pos.coords;
          if (
            Number.isFinite(latitude) &&
            Number.isFinite(longitude) &&
            !(latitude === 0 && longitude === 0)
          ) {
            resolve({ latitude, longitude });
          } else {
            resolve(null);
          }
        },
        () => {
          window.clearTimeout(timer);
          resolve(null);
        },
        { enableHighAccuracy: false, timeout: 1400, maximumAge: 120000 },
      );
    });
  } catch {
    return null;
  }
}

export default function Login({ onLogin, onGoRegister }: Props) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [successBanner, setSuccessBanner] = useState('');
  const [loading, setLoading] = useState(false);
  const [lockSeconds, setLockSeconds] = useState(0);

  // Luồng Quên mật khẩu (3 bước qua Firebase SMS OTP -> POST /api/v1/auth/reset-password)
  const [resetMode, setResetMode] = useState(false);
  const [resetStep, setResetStep] = useState<1 | 2 | 3>(1);
  const [resetPhone, setResetPhone] = useState('');
  const [resetOtp, setResetOtp] = useState('');
  const [resetToken, setResetToken] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmNewPassword, setConfirmNewPassword] = useState('');
  const [resetLoading, setResetLoading] = useState(false);
  const [resetError, setResetError] = useState('');
  const [resetNotice, setResetNotice] = useState('');
  const [resendTimer, setResendTimer] = useState(0);

  const confirmationResultRef = useRef<any>(null);
  const recaptchaVerifierRef = useRef<any>(null);

  useEffect(() => {
    setDocumentTitle(resetMode ? 'Khôi phục mật khẩu' : 'Đăng nhập');
  }, [resetMode]);

  useEffect(() => {
    if (resendTimer > 0) {
      const t = setTimeout(() => setResendTimer((c) => c - 1), 1000);
      return () => clearTimeout(t);
    }
  }, [resendTimer]);

  useEffect(() => {
    if (lockSeconds > 0) {
      const t = setTimeout(() => setLockSeconds((s) => Math.max(0, s - 1)), 1000);
      return () => clearTimeout(t);
    }
  }, [lockSeconds]);

  const formatCountdown = (secs: number) => {
    const m = Math.floor(secs / 60);
    const s = secs % 60;
    return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  };

  useEffect(() => {
    return () => {
      if (recaptchaVerifierRef.current) {
        try {
          recaptchaVerifierRef.current.clear();
        } catch {
          // ignore
        }
        recaptchaVerifierRef.current = null;
      }
    };
  }, []);

  async function initResetRecaptcha() {
    setResetError('');
    try {
      const { firebaseAuth, auth } = await loadFirebaseSdk();
      const container = document.getElementById('web-reset-recaptcha');
      if (!container) return;

      if (recaptchaVerifierRef.current) {
        try {
          recaptchaVerifierRef.current.clear();
        } catch {
          // ignore
        }
        recaptchaVerifierRef.current = null;
      }
      container.innerHTML = '';

      recaptchaVerifierRef.current = new firebaseAuth.RecaptchaVerifier(
        auth,
        'web-reset-recaptcha',
        {
          size: 'normal',
          callback: () => {
            handleSendResetSms();
          },
          'expired-callback': () => {
            setResetError(
              'Phiên xác minh reCAPTCHA đã hết hạn. Vui lòng tích lại vào ô xác minh.'
            );
          },
        }
      );

      await recaptchaVerifierRef.current.render();
    } catch (err: any) {
      setResetError(
        mapFirebaseError(err?.code, err?.message) ||
          'Không thể khởi tạo reCAPTCHA xác thực.'
      );
    }
  }

  async function handleSendResetSms(e?: React.FormEvent) {
    if (e) e.preventDefault();
    const digits = resetPhone.replace(/\D/g, '');
    if (digits.length < 9) {
      setResetError('Vui lòng nhập số điện thoại hợp lệ đã đăng ký tài khoản.');
      return;
    }

    setResetLoading(true);
    setResetError('');
    setResetNotice('');

    try {
      const { firebaseAuth, auth } = await loadFirebaseSdk();
      if (!recaptchaVerifierRef.current) {
        await initResetRecaptcha();
      }
      const phoneE164 = formatPhoneNumberE164(resetPhone);
      const confirmationResult = await firebaseAuth.signInWithPhoneNumber(
        auth,
        phoneE164,
        recaptchaVerifierRef.current
      );
      confirmationResultRef.current = confirmationResult;
      setResetStep(2);
      setResendTimer(60);
      setResetNotice(
        `Mã OTP 6 số đã được gửi qua SMS tới ${formatPhoneDisplay(resetPhone)}.`
      );
    } catch (err: any) {
      setResetError(mapFirebaseError(err?.code, err?.message));
    } finally {
      setResetLoading(false);
    }
  }

  async function handleConfirmResetOtp(e: React.FormEvent) {
    e.preventDefault();
    if (resetOtp.trim().length < 6) {
      setResetError('Vui lòng nhập đủ 6 chữ số mã OTP.');
      return;
    }
    if (!confirmationResultRef.current) {
      setResetError('Phiên xác thực không hợp lệ. Vui lòng gửi lại mã OTP.');
      return;
    }

    setResetLoading(true);
    setResetError('');

    try {
      const credential = await confirmationResultRef.current.confirm(resetOtp.trim());
      const idToken = await credential.user.getIdToken(true);
      setResetToken(idToken);
      setResetStep(3);
      setResetNotice('Xác thực số điện thoại thành công! Vui lòng đặt mật khẩu mới.');
    } catch (err: any) {
      setResetError(mapFirebaseError(err?.code, err?.message));
    } finally {
      setResetLoading(false);
    }
  }

  async function handleSaveNewPassword(e: React.FormEvent) {
    e.preventDefault();
    if (!resetToken || !resetToken.trim()) {
      setResetError('Phiên xác thực OTP không hợp lệ hoặc đã hết hạn. Vui lòng xác thực lại số điện thoại.');
      return;
    }
    const pwErr = validateStrongPassword(newPassword);
    if (pwErr) {
      setResetError(pwErr);
      return;
    }
    if (newPassword !== confirmNewPassword) {
      setResetError('Mật khẩu xác nhận không khớp.');
      return;
    }

    setResetLoading(true);
    setResetError('');

    try {
      await resetPassword(resetToken, newPassword);

      setResetMode(false);
      setResetStep(1);
      setResetOtp('');
      setResetToken('');
      setNewPassword('');
      setConfirmNewPassword('');
      setSuccessBanner('Đặt lại mật khẩu thành công! Bạn có thể đăng nhập bằng mật khẩu mới.');
    } catch (err: any) {
      setResetError(
        err instanceof ApiError
          ? err.message
          : 'Không thể đặt lại mật khẩu. Vui lòng thử lại.'
      );
    } finally {
      setResetLoading(false);
    }
  }

  function openResetMode() {
    setError('');
    setSuccessBanner('');
    setResetError('');
    setResetNotice('');
    setResetStep(1);
    setResetOtp('');
    setResetToken('');
    setNewPassword('');
    setConfirmNewPassword('');
    setResetMode(true);
    setTimeout(() => {
      initResetRecaptcha();
    }, 200);
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (lockSeconds > 0) return;
    setError('');
    setSuccessBanner('');

    const normalizedEmail = email.trim().toLowerCase();
    if (!normalizedEmail || !password) {
      setError('Vui lòng nhập đầy đủ email và mật khẩu.');
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) {
      setError('Địa chỉ email không đúng định dạng.');
      return;
    }

    setLoading(true);

    try {
      const loginCoords = await tryGetBrowserCoordsIfGranted();
      const res = await login({
        email: normalizedEmail,
        password,
        ...(loginCoords
          ? { latitude: loginCoords.latitude, longitude: loginCoords.longitude }
          : {}),
      });

      // Decode JWT token để lấy role hoặc userId nếu có
      const decoded = decodeJwt(res.accessToken);
      console.log('✅ Đăng nhập thành công:', { res, decoded });

      let rawRole = String(
        res.role ||
          (Array.isArray((res as any).roles) ? (res as any).roles[0] : (res as any).roles) ||
          decoded?.role ||
          (Array.isArray(decoded?.roles) ? decoded?.roles[0] : decoded?.roles) ||
          decoded?.roleName ||
          (Array.isArray(decoded?.authorities) ? decoded?.authorities[0] : decoded?.authorities) ||
          decoded?.['http://schemas.microsoft.com/ws/2008/06/identity/claims/role'] ||
          decoded?.scope ||
          ''
      ).toUpperCase();

      // Luôn kiểm tra getProfile nếu token chưa rõ 1 trong 3 role được phép trên Web
      let role = resolveAllowedWebRole(rawRole);
      if (!role) {
        try {
          const profile = await getProfile(res.accessToken);
          if (profile?.roleName) {
            rawRole = String(profile.roleName).toUpperCase();
            role = resolveAllowedWebRole(rawRole);
          }
        } catch {
          // Không lấy được profile -> giữ role = null để chặn an toàn
        }
      }

      // Chặn hoàn toàn tài khoản Cư dân (RESIDENT/CITIZEN) hoặc vai trò không thuộc 3 role Web
      if (!role) {
        await logout().catch(() => {});
        clearTokens();
        const isResident =
          rawRole.includes('RESIDENT') ||
          rawRole.includes('CITIZEN') ||
          rawRole.includes('USER');
        setError(
          isResident
            ? WEB_ROLE_DENIED_MESSAGE
            : 'Tài khoản của bạn không có quyền truy cập cổng Web. Hệ thống Web chỉ dành cho Quản trị viên (Admin), Quản lý điều phối (Manager) và Cán bộ kỹ thuật (Staff).'
        );
        return;
      }

      const uid = decoded?.userId || decoded?.sub || decoded?.id || normalizedEmail;
      setLockSeconds(0);
      onLogin(normalizedEmail, role, uid);
    } catch (err: any) {
      console.warn('⚠️ Login API error:', err);
      if (err instanceof ApiError && err.status === 429) {
        const waitSec = err.retryAfterSeconds || 120;
        setLockSeconds(waitSec);
        setError(
          err.message ||
            'Bạn đã nhập sai mật khẩu quá 5 lần. Tài khoản tạm khóa đăng nhập trong 2 phút, vui lòng thử lại sau.'
        );
      } else {
        const msg = err instanceof ApiError ? err.message : 'Đăng nhập không thành công. Vui lòng thử lại.';
        setError(msg);
      }
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="min-h-[100dvh] bg-[#f8fafc] flex items-center justify-center relative overflow-x-hidden overflow-y-auto select-none">
      {/* 1. NỀN THÀNH PHỐ VIỆT NAM HIỆN ĐẠI */}
      <img
        src={registerBackground}
        alt="CityFix Smart City"
        className="absolute inset-0 w-full h-full object-cover object-right md:object-center pointer-events-none opacity-80"
      />

      {/* Lớp phủ Gradient */}
      <div className="absolute inset-0 bg-gradient-to-r from-amber-500/10 via-white/70 to-white/10 pointer-events-none" />
      <div className="absolute inset-0 bg-radial from-white/30 via-transparent to-transparent pointer-events-none" />

      {/* 2. BẢN SẮC VIỆT NAM — HỌA TIẾT TRỐNG ĐỒNG ĐÔNG SƠN */}
      <div className="absolute -left-40 -top-28 md:-left-20 md:-top-16 pointer-events-none opacity-[0.32] text-[#ea580c] animate-dongson-spin">
        <svg width="900" height="900" viewBox="0 0 700 700" fill="none" stroke="currentColor">
          <circle cx="350" cy="350" r="335" strokeWidth="3.5" />
          <circle cx="350" cy="350" r="315" strokeWidth="2" strokeDasharray="6 4" />
          <circle cx="350" cy="350" r="295" strokeWidth="2.5" />

          <circle cx="350" cy="350" r="270" strokeWidth="2" />
          <circle cx="350" cy="350" r="235" strokeWidth="2" />
          {[...Array(16)].map((_, i) => {
            const angle = (i * 360) / 16;
            return (
              <g key={`lac-${i}`} transform={`rotate(${angle} 350 350)`}>
                <path
                  d="M 350,90 Q 368,98 380,93 Q 364,110 342,105 Q 330,102 322,95 Q 336,98 350,90 Z"
                  fill="currentColor"
                  fillOpacity="0.95"
                />
                <circle cx="376" cy="95" r="2" fill="currentColor" />
              </g>
            );
          })}

          <circle cx="350" cy="350" r="210" strokeWidth="2" />
          <circle cx="350" cy="350" r="180" strokeWidth="2" />
          {[...Array(20)].map((_, i) => {
            const angle = (i * 360) / 20;
            return (
              <g key={`geom-${i}`} transform={`rotate(${angle} 350 350)`}>
                <polygon points="350,182 342,195 350,208 358,195" fill="currentColor" fillOpacity="0.75" />
              </g>
            );
          })}

          <circle cx="350" cy="350" r="155" strokeWidth="2.5" strokeDasharray="6 5" />
          <circle cx="350" cy="350" r="125" strokeWidth="2" />
          <circle cx="350" cy="350" r="90" strokeWidth="2" />

          <circle cx="350" cy="350" r="55" fill="currentColor" fillOpacity="0.35" />
          {[...Array(14)].map((_, i) => {
            const angle = (i * 360) / 14;
            return (
              <g key={`sun-${i}`} transform={`rotate(${angle} 350 350)`}>
                <polygon points="350,220 336,275 364,275" fill="currentColor" fillOpacity="0.95" />
                <polygon points="350,280 340,312 360,312" fill="currentColor" fillOpacity="0.55" />
                <line x1="350" y1="270" x2="350" y2="190" strokeWidth="2.2" stroke="currentColor" />
              </g>
            );
          })}
        </svg>
      </div>

      {/* 2.1 CÀNH LÁ CÂY XANH ĐÔ THỊ */}
      <div className="absolute top-0 left-0 w-80 h-80 pointer-events-none z-0 animate-leaf-sway">
        <svg viewBox="0 0 250 250" className="w-full h-full fill-none">
          <path d="M-20,50 Q70,20 90,130 T200,200" stroke="#f97316" strokeWidth="22" strokeLinecap="round" opacity="0.75" />
          <path d="M-10,20 Q90,-5 120,80 T220,160" stroke="#ea580c" strokeWidth="14" strokeLinecap="round" opacity="0.65" />
          <g transform="translate(10, 5)">
            <path d="M0,0 Q60,40 110,100" stroke="#15803d" strokeWidth="3.5" strokeLinecap="round" />
            <path d="M25,20 C55,0 95,15 90,48 C70,60 35,48 25,20 Z" fill="#16a34a" fillOpacity="0.95" />
            <path d="M25,20 Q55,28 90,48" stroke="#15803d" strokeWidth="1.8" />
            <path d="M60,45 C90,25 128,40 120,72 C100,85 68,72 60,45 Z" fill="#22c55e" fillOpacity="0.95" />
            <path d="M60,45 Q90,52 120,72" stroke="#15803d" strokeWidth="1.8" />
            <path d="M95,80 C115,60 148,72 142,95 C125,108 100,100 95,80 Z" fill="#4ade80" fillOpacity="0.98" />
            <path d="M10,35 C-5,55 5,80 30,75 C42,60 30,40 10,35 Z" fill="#15803d" fillOpacity="0.9" />
          </g>
        </svg>
      </div>

      <div className="absolute -bottom-8 -left-8 w-[380px] h-[340px] pointer-events-none z-0 animate-leaf-sway" style={{ animationDelay: '2s' }}>
        <svg viewBox="0 0 350 300" className="w-full h-full fill-none">
          <path d="M-30,240 Q120,200 160,90 T290,10" stroke="#f97316" strokeWidth="32" strokeLinecap="round" opacity="0.8" />
          <path d="M-10,270 Q140,230 190,120 T320,40" stroke="#ea580c" strokeWidth="20" strokeLinecap="round" opacity="0.75" />
          <g transform="translate(30, 130) rotate(-18)">
            <path d="M0,120 Q60,50 130,0" stroke="#15803d" strokeWidth="3.5" strokeLinecap="round" />
            <path d="M30,80 C10,45 35,10 75,28 C85,60 60,90 30,80 Z" fill="#16a34a" fillOpacity="0.95" />
            <path d="M30,80 Q52,50 75,28" stroke="#15803d" strokeWidth="1.8" />
            <path d="M75,50 C65,15 95,-12 130,5 C135,38 105,65 75,50 Z" fill="#22c55e" fillOpacity="0.95" />
            <path d="M75,50 Q100,22 130,5" stroke="#15803d" strokeWidth="1.8" />
            <path d="M115,18 C110,-12 135,-35 162,-18 C162,12 138,30 115,18 Z" fill="#4ade80" fillOpacity="0.98" />
            <path d="M115,18 Q138,-3 162,-18" stroke="#16a34a" strokeWidth="1.8" />
            <path d="M55,105 C40,80 60,55 90,68 C98,92 78,112 55,105 Z" fill="#15803d" fillOpacity="0.9" />
          </g>
        </svg>
      </div>

      {/* 2.2 BLUEPRINT & AMBIENT CIVIC GRID */}
      <div className="absolute inset-0 bg-[linear-gradient(rgba(249,115,22,0.03)_1px,transparent_1px),linear-gradient(90deg,rgba(249,115,22,0.03)_1px,transparent_1px)] bg-[size:48px_48px] pointer-events-none" />

      {/* 2.3 TOP CIVIC SYSTEM BAR */}
      <div className="hidden sm:flex items-center absolute top-4 left-8 z-10 pointer-events-none text-[11px] font-semibold text-slate-500">
        <div className="flex items-center gap-3 bg-white/85 backdrop-blur-md px-3.5 py-1.5 rounded-full border border-slate-200/80 shadow-2xs">
          <span className="flex h-2 w-2 relative">
            <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-green-400 opacity-75" />
            <span className="relative inline-flex rounded-full h-2 w-2 bg-green-500" />
          </span>
          <span className="text-slate-700 font-bold  text-[10px]">CityFix · Cổng điều phối & quản trị đô thị</span>
          <span className="text-slate-300">|</span>
          <span className="font-mono-cf text-[10px] text-slate-500">Hệ thống trực tuyến 24/7</span>
        </div>
      </div>

      {/* 3. SMART CITY MAP ROUTE LINES */}
      <svg className="absolute inset-0 w-full h-full pointer-events-none opacity-55" xmlns="http://www.w3.org/2000/svg">
        <path
          d="M 120 700 C 450 650, 700 750, 1100 600 C 1450 480, 1700 520, 2000 450"
          fill="none"
          stroke="#f97316"
          strokeWidth="1.8"
          className="animate-route-dash"
        />
        <path
          d="M 600 200 C 850 180, 1150 350, 1500 380 C 1750 400, 1950 320, 2150 260"
          fill="none"
          stroke="#ea580c"
          strokeWidth="1.5"
          strokeOpacity="0.75"
          className="animate-route-dash"
        />
      </svg>

      {/* 4. SUBTLE SMART CITY LOCATION MARKERS */}
      <div className="hidden lg:flex items-center gap-2 absolute top-[12%] right-[14%] pointer-events-none animate-marker-float">
        <div className="relative flex items-center justify-center">
          <div className="w-3 h-3 rounded-full bg-orange-500 shadow-sm" />
          <div className="absolute -inset-1.5 rounded-full bg-orange-400/50 animate-beacon" />
        </div>
        <span className="bg-white/95 backdrop-blur-xs border border-slate-200 text-[11px] font-bold text-slate-800 px-3 py-1 rounded-full shadow-xs">
          Hạ tầng đô thị
        </span>
      </div>

      <div className="hidden md:flex items-center gap-2 absolute bottom-[32%] right-[22%] pointer-events-none animate-marker-float" style={{ animationDelay: '1.2s' }}>
        <div className="relative flex items-center justify-center">
          <div className="w-3 h-3 rounded-full bg-emerald-600 shadow-sm" />
          <div className="absolute -inset-1.5 rounded-full bg-emerald-400/50 animate-beacon" />
        </div>
        <span className="bg-white/95 backdrop-blur-xs border border-slate-200 text-[11px] font-bold text-slate-800 px-3 py-1 rounded-full shadow-xs">
          Cây xanh
        </span>
      </div>

      <div className="hidden xl:flex items-center gap-2 absolute bottom-[14%] right-[12%] pointer-events-none animate-marker-float" style={{ animationDelay: '2.4s' }}>
        <div className="relative flex items-center justify-center">
          <div className="w-3 h-3 rounded-full bg-amber-500 shadow-sm" />
          <div className="absolute -inset-1.5 rounded-full bg-amber-400/50 animate-beacon" />
        </div>
        <span className="bg-white/95 backdrop-blur-xs border border-slate-200 text-[11px] font-bold text-slate-800 px-3 py-1 rounded-full shadow-xs">
          Môi trường
        </span>
      </div>

      <div className="hidden sm:flex items-center gap-2 absolute bottom-[18%] right-[36%] pointer-events-none animate-marker-float" style={{ animationDelay: '3.2s' }}>
        <div className="relative flex items-center justify-center">
          <div className="w-3 h-3 rounded-full bg-red-500 shadow-sm" />
          <div className="absolute -inset-1.5 rounded-full bg-red-400/50 animate-beacon" />
        </div>
        <span className="bg-white/95 backdrop-blur-xs border border-slate-200 text-[11px] font-bold text-slate-800 px-3 py-1 rounded-full shadow-xs">
          Ổ gà & Mặt đường
        </span>
      </div>

      {/* 5. MAIN HERO: LOGIN / RESET PASSWORD SECTION */}
      <div className="relative z-10 w-full max-w-[400px] px-4 py-8 screen-enter">
        {/* Logo CityFix & Header */}
        <div className="flex flex-col items-center mb-5 text-center">
          <img
            src={cityfixLogo}
            alt="CityFix"
            className="w-36 h-28 object-contain -mb-3 drop-shadow-2xs"
          />
          <h2 className="text-[11px] font-bold text-slate-600  mt-1">
            {resetMode
              ? 'Khôi phục mật khẩu qua số điện thoại'
              : 'Cổng điều phối & quản trị — Đăng nhập'}
          </h2>
        </div>

        {/* Main Card */}
        <div className="bg-white/98 backdrop-blur-md rounded-2xl border border-slate-200/90 shadow-xl overflow-hidden">
          <div className="h-[3px] bg-gradient-to-r from-[#ea580c] via-[#f97316] to-[#fb923c]" />

          {!resetMode ? (
            <>
              <form onSubmit={handleSubmit} className="p-6 space-y-4">
                {successBanner && (
                  <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-2.5">
                    <p className="text-[12px] font-medium text-emerald-700">{successBanner}</p>
                  </div>
                )}

                {/* Email Field */}
                <div className="space-y-1.5">
                  <label className="text-[10px] font-bold text-slate-500  block">
                    Email
                  </label>
                  <div className="relative flex items-center">
                    <span className="absolute left-3.5 text-slate-400">
                      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                        <rect x="2" y="4" width="20" height="16" rx="2" />
                        <path d="m22 7-8.97 5.7a1.94 1.94 0 0 1-2.06 0L2 7" />
                      </svg>
                    </span>
                    <input
                      type="email"
                      value={email}
                      onChange={(e) => {
                        setEmail(e.target.value);
                        setError('');
                      }}
                      placeholder="admin@cityfix.gov.vn"
                      className="w-full bg-slate-50/90 border border-slate-300 rounded-xl pl-9 pr-3.5 py-2.5 text-[16px] sm:text-[13px] text-slate-800 placeholder-slate-400 outline-none focus:border-orange-500 focus:bg-white focus:ring-2 focus:ring-orange-500/15 transition-all"
                    />
                  </div>
                </div>

                {/* Mật khẩu Field */}
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <label className="text-[10px] font-bold text-slate-500 ">
                      Mật khẩu
                    </label>
                    <button
                      type="button"
                      onClick={openResetMode}
                      className="text-[11px] font-semibold text-orange-600 hover:text-orange-700 hover:underline cursor-pointer"
                    >
                      Quên mật khẩu?
                    </button>
                  </div>
                  <div className="relative flex items-center">
                    <span className="absolute left-3.5 text-slate-400">
                      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                        <rect x="3" y="11" width="18" height="11" rx="2" ry="2" />
                        <path d="M7 11V7a5 5 0 0 1 10 0v4" />
                      </svg>
                    </span>
                    <input
                      type={showPassword ? 'text' : 'password'}
                      value={password}
                      onChange={(e) => {
                        setPassword(e.target.value);
                        setError('');
                      }}
                      placeholder="••••••••••••"
                      className="w-full bg-slate-50/90 border border-slate-300 rounded-xl pl-9 pr-9 py-2.5 text-[16px] sm:text-[13px] text-slate-800 placeholder-slate-400 outline-none focus:border-orange-500 focus:bg-white focus:ring-2 focus:ring-orange-500/15 transition-all"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword(!showPassword)}
                      className="absolute right-3 text-slate-400 hover:text-slate-600 transition-colors cursor-pointer"
                    >
                      {showPassword ? (
                        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                          <path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19m-6.72-1.07a3 3 0 1 1-4.24-4.24" />
                          <line x1="1" y1="1" x2="23" y2="23" />
                        </svg>
                      ) : (
                        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                          <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z" />
                          <circle cx="12" cy="12" r="3" />
                        </svg>
                      )}
                    </button>
                  </div>
                </div>

                {/* Error / Rate-limit Message */}
                {error && (
                  <div className="rounded-xl border border-red-200 bg-red-50 p-2.5 space-y-1">
                    <p className="text-[12px] font-medium text-red-600">{error}</p>
                    {lockSeconds > 0 && (
                      <p className="text-[11px] font-bold text-red-700">
                        Vui lòng chờ <span className="font-mono">{formatCountdown(lockSeconds)}</span> trước khi thử đăng nhập lại.
                      </p>
                    )}
                  </div>
                )}

                {/* Button Đăng nhập */}
                <button
                  type="submit"
                  disabled={loading || lockSeconds > 0}
                  className="w-full relative group overflow-hidden rounded-xl py-2.5 px-4 active:scale-[0.98] transition-all duration-200 shadow-md hover:shadow-orange-500/25 disabled:opacity-60 disabled:cursor-not-allowed cursor-pointer mt-1"
                >
                  <div className="absolute inset-0 bg-gradient-to-r from-[#ea580c] to-[#f97316] group-hover:from-[#c2410c] group-hover:to-[#ea580c] transition-all" />
                  <div className="absolute inset-0 opacity-0 group-hover:opacity-15 bg-gradient-to-r from-transparent via-white to-transparent transition-opacity" />
                  <span className="relative flex items-center justify-center gap-1.5 text-white font-bold text-[13px]">
                    {loading ? (
                      <>
                        <svg className="animate-spin h-4 w-4 text-white" viewBox="0 0 24 24" fill="none">
                          <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                          <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
                        </svg>
                        <span>Đang xác thực...</span>
                      </>
                    ) : lockSeconds > 0 ? (
                      <span>Tạm khóa đăng nhập ({formatCountdown(lockSeconds)})</span>
                    ) : (
                      <>
                        <span>Đăng nhập</span>
                        <span className="text-[14px] font-normal transition-transform group-hover:translate-x-1">→</span>
                      </>
                    )}
                  </span>
                </button>
              </form>
            </>
          ) : (
            /* LUỒNG ĐẶT LẠI Mật khẩu 3 BƯỚC QUA FIREBASE SMS OTP */
            <div className="p-6 space-y-4">
              {/* Thanh tiến trình 3 bước */}
              <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-100">
                {[
                  { s: 1, label: 'Nhập SĐT' },
                  { s: 2, label: 'Mã OTP' },
                  { s: 3, label: 'Mật khẩu mới' },
                ].map(({ s, label }) => (
                  <div key={s} className="flex items-center gap-1.5">
                    <span
                      className={`w-5 h-5 rounded-full text-[10px] font-bold flex items-center justify-center ${
                        resetStep >= s
                          ? 'bg-orange-500 text-white'
                          : 'bg-slate-200 text-slate-500'
                      }`}
                    >
                      {s}
                    </span>
                    <span
                      className={`text-[10px] font-bold ${
                        resetStep >= s ? 'text-slate-800' : 'text-slate-400'
                      }`}
                    >
                      {label}
                    </span>
                  </div>
                ))}
              </div>

              {resetError && (
                <div className="rounded-xl border border-red-200 bg-red-50 p-2.5">
                  <p className="text-[12px] font-medium text-red-600">{resetError}</p>
                </div>
              )}

              {resetNotice && (
                <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-2.5">
                  <p className="text-[12px] font-medium text-emerald-700">{resetNotice}</p>
                </div>
              )}

              {/* Bước 1: Nhập SĐT + reCAPTCHA */}
              {resetStep === 1 && (
                <form onSubmit={handleSendResetSms} className="space-y-4">
                  <div className="space-y-1.5">
                    <label className="text-[10px] font-bold text-slate-500  block">
                      Số điện thoại đã đăng ký
                    </label>
                    <input
                      type="tel"
                      value={resetPhone}
                      onChange={(e) => {
                        setResetPhone(e.target.value);
                        setResetError('');
                      }}
                      placeholder="0901234567"
                      className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3.5 py-2.5 text-[13px] text-slate-800 outline-none focus:border-orange-500 focus:bg-white"
                    />
                  </div>

                  <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-center space-y-2">
                    <p className="text-[11px] text-slate-600 font-medium">
                      Xác nhận bảo mật reCAPTCHA để nhận mã OTP SMS:
                    </p>
                    <div
                      id="web-reset-recaptcha"
                      className="flex items-center justify-center min-h-[78px]"
                    />
                  </div>

                  <button
                    type="submit"
                    disabled={resetLoading || resetPhone.replace(/\D/g, '').length < 9}
                    className="w-full relative rounded-xl overflow-hidden py-2.5 px-4 disabled:opacity-50 cursor-pointer"
                  >
                    <div className="absolute inset-0 bg-gradient-to-r from-[#ea580c] to-[#f97316]" />
                    <span className="relative text-white font-bold text-[13px]">
                      {resetLoading ? 'Đang gửi mã OTP...' : 'Gửi mã OTP qua SMS'}
                    </span>
                  </button>
                </form>
              )}

              {/* Bước 2: Nhập mã OTP 6 số */}
              {resetStep === 2 && (
                <form onSubmit={handleConfirmResetOtp} className="space-y-4">
                  <div className="space-y-1.5 text-center">
                    <label className="text-[10px] font-bold text-slate-500  block">
                      Nhập mã OTP 6 chữ số
                    </label>
                    <input
                      type="text"
                      maxLength={6}
                      value={resetOtp}
                      onChange={(e) => {
                        setResetOtp(e.target.value.replace(/\D/g, '').slice(0, 6));
                        setResetError('');
                      }}
                      placeholder="123456"
                      className="w-full text-center text-[22px] tracking-[0.35em] font-mono font-bold bg-slate-50 border border-slate-300 rounded-xl py-2.5 text-slate-900 outline-none focus:border-orange-500"
                    />
                  </div>

                  <button
                    type="submit"
                    disabled={resetLoading || resetOtp.length < 6}
                    className="w-full relative rounded-xl overflow-hidden py-2.5 px-4 disabled:opacity-50 cursor-pointer"
                  >
                    <div className="absolute inset-0 bg-gradient-to-r from-[#ea580c] to-[#f97316]" />
                    <span className="relative text-white font-bold text-[13px]">
                      {resetLoading ? 'Đang xác minh...' : 'Xác nhận mã OTP'}
                    </span>
                  </button>

                  <div className="text-center">
                    <button
                      type="button"
                      disabled={resendTimer > 0 || resetLoading}
                      onClick={() => {
                        setResetStep(1);
                        setTimeout(() => initResetRecaptcha(), 150);
                      }}
                      className="text-[11px] font-semibold text-orange-600 hover:text-orange-700 disabled:text-slate-400 cursor-pointer"
                    >
                      {resendTimer > 0
                        ? `Gửi lại mã OTP sau (${resendTimer}s)`
                        : 'Đổi số điện thoại / Gửi lại mã OTP'}
                    </button>
                  </div>
                </form>
              )}

              {/* Bước 3: Đặt mật khẩu mới */}
              {resetStep === 3 && (
                <form onSubmit={handleSaveNewPassword} className="space-y-4">
                  <div className="space-y-1.5">
                    <label className="text-[10px] font-bold text-slate-500  block">
                      Mật khẩu mới
                    </label>
                    <input
                      type="password"
                      value={newPassword}
                      onChange={(e) => {
                        setNewPassword(e.target.value);
                        setResetError('');
                      }}
                      placeholder="Tối thiểu 10 ký tự (Hoa, thường, số, đặc biệt)"
                      className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3.5 py-2.5 text-[13px] text-slate-800 outline-none focus:border-orange-500"
                    />
                    {(() => {
                      const checks = getPasswordRuleChecks(newPassword);
                      const rules = [
                        { ok: checks.hasMinLen, label: '≥ 10 ký tự' },
                        { ok: checks.hasUpper, label: 'Chữ hoa' },
                        { ok: checks.hasLower, label: 'Chữ thường' },
                        { ok: checks.hasDigit, label: 'Chữ số' },
                        { ok: checks.hasSpecial, label: 'Ký tự đặc biệt' },
                      ];
                      return (
                        <div className="rounded-xl bg-slate-50 border border-slate-200/80 px-3 py-2 flex flex-wrap gap-x-2.5 gap-y-1">
                          {rules.map((r) => (
                            <span
                              key={r.label}
                              className={`text-[10.5px] font-medium inline-flex items-center gap-1 ${
                                r.ok ? 'text-emerald-600' : 'text-slate-400'
                              }`}
                            >
                              <span>{r.ok ? '✓' : '•'}</span>
                              <span>{r.label}</span>
                            </span>
                          ))}
                        </div>
                      );
                    })()}
                  </div>

                  <div className="space-y-1.5">
                    <label className="text-[10px] font-bold text-slate-500  block">
                      XÁC NHẬN Mật khẩu mới
                    </label>
                    <input
                      type="password"
                      value={confirmNewPassword}
                      onChange={(e) => {
                        setConfirmNewPassword(e.target.value);
                        setResetError('');
                      }}
                      placeholder="Nhập lại mật khẩu mới"
                      className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3.5 py-2.5 text-[13px] text-slate-800 outline-none focus:border-orange-500"
                    />
                  </div>

                  <button
                    type="submit"
                    disabled={resetLoading}
                    className="w-full relative rounded-xl overflow-hidden py-2.5 px-4 disabled:opacity-50 cursor-pointer"
                  >
                    <div className="absolute inset-0 bg-gradient-to-r from-[#ea580c] to-[#f97316]" />
                    <span className="relative text-white font-bold text-[13px]">
                      {resetLoading ? 'Đang cập nhật...' : 'Lưu mật khẩu mới'}
                    </span>
                  </button>
                </form>
              )}

              <div className="pt-2 border-t border-slate-100 text-center">
                <button
                  type="button"
                  onClick={() => setResetMode(false)}
                  className="text-[12px] font-semibold text-slate-600 hover:text-slate-900 cursor-pointer"
                >
                  ← Quay lại Đăng nhập
                </button>
              </div>
            </div>
          )}
        </div>

        {/* 6. SLOGAN */}
        <div className="flex flex-col items-center mt-4 text-center">
          <p className="text-[12px] font-medium text-slate-600 italic tracking-wide">
            "Vì một đô thị xanh — sạch — an toàn."
          </p>
          <div className="w-8 h-[2px] bg-orange-500 rounded-full mt-1 opacity-80" />
        </div>

        {/* Link Đăng ký cán bộ */}
        <p className="text-center text-[12px] text-slate-500 mt-3">
          Chưa có tài khoản cán bộ?{' '}
          <button
            type="button"
            onClick={onGoRegister}
            className="text-orange-600 hover:text-orange-700 font-bold hover:underline transition-colors cursor-pointer"
          >
            Đăng ký ngay
          </button>
        </p>
      </div>
    </div>
  );
}
