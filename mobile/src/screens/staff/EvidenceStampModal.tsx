import React, { useState, useRef, useEffect } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  Modal,
  StyleSheet,
  Image,
  TextInput,
  ScrollView,
  ActivityIndicator,
  Platform,
  KeyboardAvoidingView,
  Alert,
} from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import * as Location from 'expo-location';
import { captureRef } from 'react-native-view-shot';
import { Ionicons } from '@expo/vector-icons';
import {
  StaffTicketStep,
  StaffTicketStepEvidence,
  submitStaffEvidence,
} from '../../api';
import {
  formatStandardAddress,
  formatWardName,
  formatProvinceName,
} from '../../constants/vnProvinces2025';

export interface StampedPhotoItem {
  id: string;
  rawUri: string;
  stampedUri: string;
  timestamp: string;
  address: string;
  coordsText: string;
}

interface Props {
  visible: boolean;
  onClose: () => void;
  ticketId: string;
  ticketAddress?: string;
  ticketLat?: number;
  ticketLng?: number;
  staffName?: string;
  steps: StaffTicketStep[];
  initialStepId?: string;
  onSuccess: (stepId: string, uploadedEvidences: StaffTicketStepEvidence[]) => void;
}

function formatNowTimestamp(): string {
  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(now.getHours())}:${pad(now.getMinutes())}:${pad(now.getSeconds())} - ${pad(
    now.getDate()
  )}/${pad(now.getMonth() + 1)}/${now.getFullYear()}`;
}

function getStepDisplayName(st: StaffTicketStep, idx: number): string {
  const raw = (
    st.stepName ||
    st.name ||
    st.title ||
    st.notes ||
    `Bước ${idx + 1}`
  ).trim();
  return raw ? raw.charAt(0).toUpperCase() + raw.slice(1) : `Bước ${idx + 1}`;
}

export default function EvidenceStampModal({
  visible,
  onClose,
  ticketId,
  ticketAddress,
  ticketLat,
  ticketLng,
  staffName,
  steps,
  initialStepId,
  onSuccess,
}: Props) {
  const [selectedStepId, setSelectedStepId] = useState<string>(initialStepId || '');
  const [photos, setPhotos] = useState<StampedPhotoItem[]>([]);
  const [resolutionNote, setResolutionNote] = useState<string>('');
  const [submitting, setSubmitting] = useState<boolean>(false);

  // State cho ảnh đang được đóng dấu (pending captureRef)
  const [pendingRawUri, setPendingRawUri] = useState<string | null>(null);
  const [pendingTimestamp, setPendingTimestamp] = useState<string>('');
  const [pendingAddress, setPendingAddress] = useState<string>('');
  const [pendingCoords, setPendingCoords] = useState<string>('');
  const [processingPhoto, setProcessingPhoto] = useState<boolean>(false);

  const stampCanvasRef = useRef<any>(null);

  useEffect(() => {
    if (visible) {
      if (initialStepId) {
        setSelectedStepId(initialStepId);
      } else if (steps.length > 0) {
        const activeStep =
          steps.find(
            (s) =>
              s.status === 'IN_PROGRESS' ||
              s.status === 'ASSIGNED' ||
              s.status === 'PENDING'
          ) || steps[0];
        setSelectedStepId(
          activeStep.id || activeStep.ticketStepId || activeStep.stepId || ''
        );
      }
    } else {
      setPhotos([]);
      setResolutionNote('');
      setPendingRawUri(null);
      setProcessingPhoto(false);
    }
  }, [visible, initialStepId, steps]);

  const activeStepObj = steps.find(
    (s) => (s.id || s.ticketStepId || s.stepId) === selectedStepId
  );
  const activeStepName = activeStepObj
    ? getStepDisplayName(activeStepObj, steps.indexOf(activeStepObj))
    : 'Xử lý hiện trường';

  // Lấy thông tin vị trí + địa chỉ thực tế tại thời điểm chụp
  const resolveLocationStamp = async (): Promise<{
    address: string;
    coordsText: string;
  }> => {
    try {
      const { status } = await Location.requestForegroundPermissionsAsync();
      if (status === 'granted') {
        const pos = await Location.getCurrentPositionAsync({
          accuracy: Location.Accuracy.Balanced,
        });
        const { latitude, longitude } = pos.coords;
        const coordsText = `${latitude.toFixed(6)}, ${longitude.toFixed(6)}`;

        try {
          const geo = await Location.reverseGeocodeAsync({ latitude, longitude });
          if (geo && geo.length > 0) {
            const g = geo[0];
            const namePart = g.name && g.name !== g.street ? g.name.trim() : '';
            const streetPart = (g.street || '').trim();
            const streetFull = [namePart, streetPart]
              .filter(Boolean)
              .filter((v, i, a) => a.indexOf(v) === i)
              .join(' ');

            const adminCandidates = [g.district, g.subregion]
              .filter(Boolean)
              .map((s) => s!.trim());
            let wardStr = '';
            let distStr = '';
            for (const item of adminCandidates) {
              if (/^(phường|p\.)\s+/i.test(item) || /^phường\b/i.test(item)) {
                wardStr = formatWardName(item);
              } else if (/^(xã|x\.|thị trấn|tt\.)\s+/i.test(item)) {
                wardStr = item;
              } else if (/^(quận|q\.|huyện|h\.|thị xã|tx\.)\s+/i.test(item)) {
                distStr = item;
              } else if (!wardStr) {
                wardStr = formatWardName(item);
              } else if (!distStr) {
                distStr = item;
              }
            }
            if (wardStr && !/^(P\.|Xã|Thị trấn)/i.test(wardStr)) {
              wardStr = formatWardName(wardStr);
            }

            const cityStr = formatProvinceName((g.city || g.region || '').trim());
            const addr = [streetFull, wardStr, distStr, cityStr]
              .filter(Boolean)
              .filter((v, i, a) => a.indexOf(v) === i)
              .join(', ');

            if (addr) {
              return { address: formatStandardAddress(addr), coordsText };
            }
          }
        } catch {
          // ignore reverse geocode err
        }

        return {
          address: formatStandardAddress(ticketAddress) || coordsText,
          coordsText,
        };
      }
    } catch (e) {
      console.warn('Location stamp fallback:', e);
    }

    const fallbackCoords =
      ticketLat && ticketLng
        ? `${ticketLat.toFixed(6)}, ${ticketLng.toFixed(6)}`
        : 'Theo vị trí hồ sơ';
    return {
      address: ticketAddress || 'Hiện trường xử lý sự cố',
      coordsText: fallbackCoords,
    };
  };

  const startStampForPhoto = async (rawUri: string) => {
    setProcessingPhoto(true);
    const nowStr = formatNowTimestamp();
    const loc = await resolveLocationStamp();

    setPendingTimestamp(nowStr);
    setPendingAddress(loc.address);
    setPendingCoords(loc.coordsText);
    setPendingRawUri(rawUri);
  };

  // Khi ảnh trong khung đóng dấu đã tải xong, chụp lại View thành file ảnh mới có chứa chữ Ngày giờ + Địa chỉ
  const handleStampImageLoaded = async () => {
    if (!pendingRawUri) return;

    try {
      // Đợi 180ms để layout & text trên ảnh render hoàn tất
      await new Promise((r) => setTimeout(r, 180));

      let finalUri = pendingRawUri;
      if (stampCanvasRef.current) {
        try {
          const capturedUri = await captureRef(stampCanvasRef, {
            format: 'jpg',
            quality: 0.9,
            result: 'tmpfile',
          });
          if (capturedUri) {
            finalUri = capturedUri;
          }
        } catch (capErr) {
          console.warn('captureRef fallback to rawUri:', capErr);
        }
      }

      const newItem: StampedPhotoItem = {
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        rawUri: pendingRawUri,
        stampedUri: finalUri,
        timestamp: pendingTimestamp,
        address: pendingAddress,
        coordsText: pendingCoords,
      };

      setPhotos((prev) => [...prev, newItem]);
    } finally {
      setPendingRawUri(null);
      setProcessingPhoto(false);
    }
  };

  const handleTakeCameraPhoto = async () => {
    if (processingPhoto || submitting) return;
    try {
      const perm = await ImagePicker.requestCameraPermissionsAsync();
      if (!perm.granted) {
        Alert.alert(
          'Yêu cầu quyền Camera',
          'CityFix cần quyền sử dụng máy ảnh để chụp ảnh hiện trường xử lý sự cố.'
        );
        return;
      }

      const res = await ImagePicker.launchCameraAsync({
        mediaTypes: ImagePicker.MediaTypeOptions.Images,
        quality: 0.85,
        allowsEditing: false,
      });

      if (res.canceled || !res.assets?.[0]?.uri) return;
      await startStampForPhoto(res.assets[0].uri);
    } catch (err: any) {
      Alert.alert('Lỗi chụp ảnh', err?.message || 'Không thể mở máy ảnh.');
      setProcessingPhoto(false);
    }
  };

  const handleRemovePhoto = (id: string) => {
    setPhotos((prev) => prev.filter((p) => p.id !== id));
  };

  const handleSubmit = async () => {
    if (!selectedStepId) {
      Alert.alert(
        'Chưa chọn bước xử lý',
        'Vui lòng chọn bước công việc tương ứng để đính kèm ảnh minh chứng.'
      );
      return;
    }
    if (photos.length === 0) {
      Alert.alert(
        'Chưa có ảnh chụp',
        'Vui lòng chụp ít nhất 1 ảnh hiện trường bằng Camera trước khi hoàn tất.'
      );
      return;
    }

    try {
      setSubmitting(true);
      const uris = photos.map((p) => p.stampedUri);
      const uploaded = await submitStaffEvidence(
        selectedStepId,
        uris,
        resolutionNote.trim() || undefined
      );

      Alert.alert(
        'Cập nhật thành công',
        'Đã lưu và đính kèm ảnh minh chứng (kèm dấu thời gian & tọa độ GPS) vào hồ sơ thành công!'
      );
      onSuccess(selectedStepId, uploaded);
      onClose();
    } catch (err: any) {
      Alert.alert(
        'Không thể tải ảnh minh chứng',
        err?.message || 'Đã xảy ra lỗi khi tải ảnh lên máy chủ. Vui lòng thử lại sau.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  const isSubmitDisabled = photos.length === 0 || submitting || processingPhoto;

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      onRequestClose={onClose}
    >
      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            {/* Thanh điểm nhấn màu cam thương hiệu */}
            <View style={styles.modalAccentBar} />

            <View style={styles.modalInner}>
              {/* Header */}
              <View style={styles.modalHeader}>
                <View style={styles.modalHeaderLeft}>
                  <View style={styles.iconBadge}>
                    <Ionicons name="camera" size={20} color="#f97316" />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.modalTitle}>Chụp & Nộp Bằng Chứng</Text>
                    <Text style={styles.modalSub} numberOfLines={1}>
                      Tự động đóng dấu Ngày giờ & Địa chỉ lên ảnh
                    </Text>
                  </View>
                </View>

                <TouchableOpacity onPress={onClose} style={styles.closeBtn}>
                  <Ionicons name="close" size={19} color="#64748b" />
                </TouchableOpacity>
              </View>

              <ScrollView
                showsVerticalScrollIndicator={false}
                style={{ maxHeight: 490 }}
                contentContainerStyle={{ gap: 14, paddingBottom: 4 }}
              >
                {/* Chọn bước áp dụng nếu hồ sơ có nhiều bước */}
                {steps.length > 1 ? (
                  <View style={styles.fieldSection}>
                    <View style={styles.fieldLabelRow}>
                      <Ionicons name="layers-outline" size={13} color="#f97316" />
                      <Text style={styles.fieldLabel}>BƯỚC XỬ LÝ ÁP DỤNG</Text>
                    </View>
                    <ScrollView
                      horizontal
                      showsHorizontalScrollIndicator={false}
                      contentContainerStyle={styles.stepChipList}
                    >
                      {steps.map((st, idx) => {
                        const sId = st.id || st.ticketStepId || st.stepId || '';
                        const isSelected = sId === selectedStepId;
                        return (
                          <TouchableOpacity
                            key={sId || idx}
                            style={[
                              styles.stepChip,
                              isSelected && styles.stepChipActive,
                            ]}
                            onPress={() => setSelectedStepId(sId)}
                            activeOpacity={0.8}
                          >
                            <View
                              style={[
                                styles.stepChipNum,
                                isSelected && styles.stepChipNumActive,
                              ]}
                            >
                              <Text
                                style={[
                                  styles.stepChipNumText,
                                  isSelected && styles.stepChipNumTextActive,
                                ]}
                              >
                                {idx + 1}
                              </Text>
                            </View>
                            <Text
                              style={[
                                styles.stepChipText,
                                isSelected && styles.stepChipTextActive,
                              ]}
                              numberOfLines={1}
                            >
                              {getStepDisplayName(st, idx)}
                            </Text>
                          </TouchableOpacity>
                        );
                      })}
                    </ScrollView>
                  </View>
                ) : steps.length === 1 ? (
                  <View style={styles.singleStepBanner}>
                    <Ionicons name="layers-outline" size={14} color="#ea580c" />
                    <Text style={styles.singleStepBannerText} numberOfLines={1}>
                      Bước xử lý:{' '}
                      <Text style={styles.singleStepBannerStrong}>
                        {activeStepName}
                      </Text>
                    </Text>
                  </View>
                ) : null}

                {/* Khu vực chụp ảnh bằng Camera trực tiếp (Đã bỏ nút Thư viện) */}
                {photos.length === 0 && !pendingRawUri ? (
                  <View style={styles.cameraDropzone}>
                    <View style={styles.cameraDropzoneIconCircle}>
                      <Ionicons name="camera" size={24} color="#ea580c" />
                    </View>
                    <Text style={styles.cameraDropzoneTitle}>
                      Chụp ảnh hiện trường thực tế
                    </Text>
                    <Text style={styles.cameraDropzoneSub}>
                      Ảnh chụp trực tiếp từ Camera sẽ được gắn dấu thời gian & tọa độ GPS
                    </Text>
                    <TouchableOpacity
                      style={styles.cameraPrimaryBtn}
                      onPress={handleTakeCameraPhoto}
                      disabled={processingPhoto || submitting}
                      activeOpacity={0.85}
                    >
                      {processingPhoto ? (
                        <ActivityIndicator size="small" color="#ffffff" />
                      ) : (
                        <Ionicons name="camera-outline" size={19} color="#ffffff" />
                      )}
                      <Text style={styles.cameraPrimaryBtnText}>
                        {processingPhoto ? 'ĐANG ĐÓNG DẤU ẢNH...' : 'CHỤP ẢNH CAMERA'}
                      </Text>
                    </TouchableOpacity>
                  </View>
                ) : (
                  <TouchableOpacity
                    style={[
                      styles.cameraCompactBtn,
                      processingPhoto && styles.cameraCompactBtnProcessing,
                    ]}
                    onPress={handleTakeCameraPhoto}
                    disabled={processingPhoto || submitting}
                    activeOpacity={0.85}
                  >
                    {processingPhoto ? (
                      <ActivityIndicator size="small" color="#ea580c" />
                    ) : (
                      <Ionicons name="camera-outline" size={18} color="#ea580c" />
                    )}
                    <Text style={styles.cameraCompactBtnText}>
                      {processingPhoto
                        ? 'ĐANG ĐÓNG DẤU ẢNH...'
                        : 'CHỤP THÊM ẢNH CAMERA'}
                    </Text>
                  </TouchableOpacity>
                )}

                {/* Khung kết xuất đóng dấu (Watermark Canvas) khi đang xử lý ảnh mới chụp */}
                {pendingRawUri && (
                  <View style={styles.stampPreviewSection}>
                    <View style={styles.processingBanner}>
                      <ActivityIndicator size="small" color="#f97316" />
                      <Text style={styles.processingBannerText}>
                        Đang gắn Ngày giờ & Địa chỉ hiện trường lên bức ảnh...
                      </Text>
                    </View>

                    <View
                      ref={stampCanvasRef}
                      collapsable={false}
                      style={styles.stampCanvasBox}
                    >
                      <Image
                        source={{ uri: pendingRawUri }}
                        style={styles.stampCanvasImage}
                        resizeMode="cover"
                        onLoadEnd={handleStampImageLoaded}
                      />

                      {/* CityFix watermark */}
                      <View style={styles.watermarkOverlay}>
                        <Image
                          source={require('../../../assets/logo.png')}
                          style={styles.watermarkLogo}
                          resizeMode="contain"
                        />
                        <View style={styles.watermarkDetails}>
                          <Text style={styles.watermarkTimeText} numberOfLines={1}>
                            {pendingTimestamp}
                          </Text>
                          <Text style={styles.watermarkAddressText} numberOfLines={2}>
                            {pendingAddress}
                          </Text>
                          <Text style={styles.watermarkMetaText} numberOfLines={2}>
                            GPS: {pendingCoords}
                            {staffName ? `  ·  Cán bộ: ${staffName}` : ''}
                          </Text>
                        </View>
                      </View>
                    </View>
                  </View>
                )}

                {/* Danh sách các ảnh đã đóng dấu xong */}
                {photos.length > 0 && (
                  <View style={styles.fieldSection}>
                    <View style={styles.fieldHeaderBetween}>
                      <View style={styles.fieldLabelRow}>
                        <Ionicons
                          name="checkmark-circle"
                          size={14}
                          color="#f97316"
                        />
                        <Text style={styles.fieldLabel}>ẢNH ĐÃ ĐÓNG DẤU</Text>
                      </View>
                      <View style={styles.photoCountPill}>
                        <Text style={styles.photoCountPillText}>
                          {photos.length} ảnh
                        </Text>
                      </View>
                    </View>

                    <View style={styles.stampedList}>
                      {photos.map((item) => (
                        <View key={item.id} style={styles.stampedCard}>
                          <Image
                            source={{ uri: item.stampedUri }}
                            style={styles.stampedCardImage}
                            resizeMode="cover"
                          />
                          <TouchableOpacity
                            style={styles.removePhotoBtn}
                            onPress={() => handleRemovePhoto(item.id)}
                            activeOpacity={0.8}
                          >
                            <Ionicons name="trash-outline" size={16} color="#dc2626" />
                          </TouchableOpacity>
                          <View style={styles.stampedInfoStrip}>
                            <View style={styles.stampedInfoRow}>
                              <Ionicons
                                name="time-outline"
                                size={13}
                                color="#ea580c"
                              />
                              <Text style={styles.stampedInfoTime}>
                                {item.timestamp}
                              </Text>
                            </View>
                            <View style={styles.stampedInfoRow}>
                              <Ionicons
                                name="location-outline"
                                size={13}
                                color="#64748b"
                              />
                              <Text style={styles.stampedInfoAddr} numberOfLines={1}>
                                {item.address}
                              </Text>
                            </View>
                          </View>
                        </View>
                      ))}
                    </View>
                  </View>
                )}

                {/* Ghi chú kết quả xử lý */}
                <View style={styles.fieldSection}>
                  <View style={styles.fieldLabelRow}>
                    <Ionicons
                      name="document-text-outline"
                      size={13}
                      color="#f97316"
                    />
                    <Text style={styles.fieldLabel}>GHI CHÚ NGHIỆM THU / XỬ LÝ</Text>
                  </View>
                  <TextInput
                    style={styles.noteInput}
                    multiline
                    numberOfLines={3}
                    value={resolutionNote}
                    onChangeText={setResolutionNote}
                    placeholder="Mô tả kết quả khắc phục sự cố tại hiện trường..."
                    placeholderTextColor="#94a3b8"
                  />
                </View>
              </ScrollView>

              {/* Footer Actions */}
              <View style={styles.footerRow}>
                <TouchableOpacity
                  style={styles.cancelBtn}
                  onPress={onClose}
                  disabled={submitting}
                  activeOpacity={0.8}
                >
                  <Text style={styles.cancelBtnText}>Đóng</Text>
                </TouchableOpacity>

                <TouchableOpacity
                  style={[
                    styles.submitBtn,
                    isSubmitDisabled && styles.submitBtnDisabled,
                  ]}
                  onPress={handleSubmit}
                  disabled={isSubmitDisabled}
                  activeOpacity={0.85}
                >
                  {submitting ? (
                    <ActivityIndicator size="small" color="#ffffff" />
                  ) : (
                    <>
                      <Ionicons
                        name="cloud-upload-outline"
                        size={17}
                        color={isSubmitDisabled ? '#94a3b8' : '#ffffff'}
                      />
                      <Text
                        style={[
                          styles.submitBtnText,
                          isSubmitDisabled && styles.submitBtnTextDisabled,
                        ]}
                      >
                        GỬI BẰNG CHỨNG ({photos.length})
                      </Text>
                    </>
                  )}
                </TouchableOpacity>
              </View>
            </View>
          </View>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.58)',
    justifyContent: 'center',
    paddingHorizontal: 16,
    paddingVertical: 20,
  },
  modalCard: {
    backgroundColor: '#ffffff',
    borderRadius: 24,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: '#fed7aa',
    shadowColor: '#0f172a',
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.2,
    shadowRadius: 22,
    elevation: 10,
  },
  modalAccentBar: {
    height: 4,
    backgroundColor: '#f97316',
  },
  modalInner: {
    padding: 18,
  },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingBottom: 14,
    marginBottom: 14,
    borderBottomWidth: 1,
    borderBottomColor: '#f1f5f9',
  },
  modalHeaderLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    flex: 1,
  },
  iconBadge: {
    width: 42,
    height: 42,
    borderRadius: 13,
    backgroundColor: '#fff7ed',
    borderWidth: 1,
    borderColor: '#fed7aa',
    justifyContent: 'center',
    alignItems: 'center',
  },
  modalTitle: {
    fontSize: 16,
    fontWeight: '800',
    color: '#0f172a',
    letterSpacing: -0.2,
  },
  modalSub: {
    fontSize: 11,
    color: '#64748b',
    marginTop: 2,
    lineHeight: 15,
  },
  closeBtn: {
    width: 34,
    height: 34,
    borderRadius: 11,
    backgroundColor: '#f8fafc',
    borderWidth: 1,
    borderColor: '#e2e8f0',
    justifyContent: 'center',
    alignItems: 'center',
    marginLeft: 10,
  },
  fieldSection: {
    gap: 8,
  },
  fieldHeaderBetween: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  fieldLabelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  fieldLabel: {
    fontSize: 11,
    fontWeight: '800',
    color: '#475569',
    letterSpacing: 0.6,
  },
  stepChipList: {
    gap: 8,
    paddingVertical: 1,
  },
  stepChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    maxWidth: 230,
    paddingHorizontal: 11,
    paddingVertical: 8,
    borderRadius: 11,
    backgroundColor: '#f8fafc',
    borderWidth: 1,
    borderColor: '#e2e8f0',
  },
  stepChipActive: {
    backgroundColor: '#fff7ed',
    borderColor: '#f97316',
  },
  stepChipNum: {
    width: 19,
    height: 19,
    borderRadius: 6,
    backgroundColor: '#e2e8f0',
    justifyContent: 'center',
    alignItems: 'center',
  },
  stepChipNumActive: {
    backgroundColor: '#f97316',
  },
  stepChipNumText: {
    fontSize: 10,
    fontWeight: '800',
    color: '#64748b',
  },
  stepChipNumTextActive: {
    color: '#ffffff',
  },
  stepChipText: {
    fontSize: 12,
    fontWeight: '600',
    color: '#475569',
    flexShrink: 1,
  },
  stepChipTextActive: {
    color: '#ea580c',
    fontWeight: '800',
  },
  singleStepBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    backgroundColor: '#fffaf5',
    borderWidth: 1,
    borderColor: '#ffedd5',
    borderRadius: 11,
    paddingHorizontal: 12,
    paddingVertical: 9,
  },
  singleStepBannerText: {
    fontSize: 12,
    color: '#64748b',
    flex: 1,
  },
  singleStepBannerStrong: {
    fontWeight: '700',
    color: '#ea580c',
  },
  cameraDropzone: {
    backgroundColor: '#fffaf5',
    borderWidth: 1.5,
    borderStyle: 'dashed',
    borderColor: '#fdba74',
    borderRadius: 16,
    paddingHorizontal: 16,
    paddingVertical: 18,
    alignItems: 'center',
    gap: 6,
  },
  cameraDropzoneIconCircle: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: '#ffedd5',
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 2,
  },
  cameraDropzoneTitle: {
    fontSize: 14,
    fontWeight: '800',
    color: '#0f172a',
  },
  cameraDropzoneSub: {
    fontSize: 11.5,
    color: '#64748b',
    textAlign: 'center',
    lineHeight: 16,
    paddingHorizontal: 8,
    marginBottom: 6,
  },
  cameraPrimaryBtn: {
    width: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: '#f97316',
    borderRadius: 13,
    paddingVertical: 13,
    shadowColor: '#f97316',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.25,
    shadowRadius: 8,
    elevation: 3,
  },
  cameraPrimaryBtnText: {
    fontSize: 12.5,
    fontWeight: '800',
    color: '#ffffff',
    letterSpacing: 0.4,
  },
  cameraCompactBtn: {
    width: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: '#fff7ed',
    borderWidth: 1.5,
    borderColor: '#f97316',
    borderRadius: 13,
    paddingVertical: 12,
  },
  cameraCompactBtnProcessing: {
    borderColor: '#fdba74',
    opacity: 0.85,
  },
  cameraCompactBtnText: {
    fontSize: 12,
    fontWeight: '800',
    color: '#ea580c',
    letterSpacing: 0.35,
  },
  stampPreviewSection: {
    gap: 9,
  },
  processingBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
    backgroundColor: '#fff7ed',
    borderWidth: 1,
    borderColor: '#fed7aa',
    borderRadius: 11,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  processingBannerText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#ea580c',
    flex: 1,
    lineHeight: 16,
  },
  stampCanvasBox: {
    width: '100%',
    height: 250,
    borderRadius: 14,
    overflow: 'hidden',
    backgroundColor: '#0f172a',
    position: 'relative',
    borderWidth: 1,
    borderColor: '#fed7aa',
  },
  stampCanvasImage: {
    width: '100%',
    height: '100%',
  },
  watermarkOverlay: {
    position: 'absolute',
    left: 10,
    bottom: 10,
    maxWidth: '88%',
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: 9,
    backgroundColor: 'rgba(11, 27, 47, 0.86)',
    borderLeftWidth: 3,
    borderLeftColor: '#f97316',
    borderTopRightRadius: 10,
    borderBottomRightRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 8,
  },
  watermarkLogo: {
    width: 38,
    height: 38,
    backgroundColor: '#ffffff',
    borderRadius: 7,
  },
  watermarkDetails: {
    flexShrink: 1,
    gap: 3,
  },
  watermarkTimeText: {
    fontSize: 10,
    fontWeight: '800',
    color: '#ffffff',
    lineHeight: 14,
  },
  watermarkAddressText: {
    fontSize: 9,
    fontWeight: '700',
    color: '#f8fafc',
    lineHeight: 13,
  },
  watermarkMetaText: {
    fontSize: 8,
    color: '#cbd5e1',
    lineHeight: 12,
  },
  photoCountPill: {
    backgroundColor: '#fff7ed',
    borderWidth: 1,
    borderColor: '#fed7aa',
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 999,
  },
  photoCountPillText: {
    fontSize: 10,
    fontWeight: '800',
    color: '#ea580c',
  },
  stampedList: {
    gap: 12,
  },
  stampedCard: {
    borderRadius: 14,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: '#fed7aa',
    backgroundColor: '#fffaf5',
    position: 'relative',
  },
  stampedCardImage: {
    width: '100%',
    height: 215,
    backgroundColor: '#f1f5f9',
  },
  removePhotoBtn: {
    position: 'absolute',
    top: 10,
    right: 10,
    width: 32,
    height: 32,
    borderRadius: 10,
    backgroundColor: 'rgba(255, 255, 255, 0.95)',
    borderWidth: 1,
    borderColor: '#fecaca',
    justifyContent: 'center',
    alignItems: 'center',
  },
  stampedInfoStrip: {
    paddingHorizontal: 12,
    paddingVertical: 9,
    backgroundColor: '#ffffff',
    borderTopWidth: 1,
    borderTopColor: '#ffedd5',
    gap: 4,
  },
  stampedInfoRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  stampedInfoTime: {
    fontSize: 11,
    fontWeight: '800',
    color: '#ea580c',
  },
  stampedInfoAddr: {
    fontSize: 11,
    fontWeight: '600',
    color: '#475569',
    flex: 1,
  },
  noteInput: {
    backgroundColor: '#f8fafc',
    borderWidth: 1,
    borderColor: '#e2e8f0',
    borderRadius: 13,
    paddingHorizontal: 13,
    paddingVertical: 11,
    fontSize: 13,
    color: '#0f172a',
    minHeight: 84,
    textAlignVertical: 'top',
  },
  footerRow: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 16,
    paddingTop: 14,
    borderTopWidth: 1,
    borderTopColor: '#f1f5f9',
  },
  cancelBtn: {
    flex: 1,
    backgroundColor: '#f8fafc',
    borderWidth: 1,
    borderColor: '#e2e8f0',
    borderRadius: 13,
    paddingVertical: 13,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cancelBtnText: {
    fontSize: 13,
    fontWeight: '700',
    color: '#475569',
  },
  submitBtn: {
    flex: 1.85,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    backgroundColor: '#f97316',
    borderRadius: 13,
    paddingVertical: 13,
    borderWidth: 1,
    borderColor: '#f97316',
    shadowColor: '#f97316',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.25,
    shadowRadius: 8,
    elevation: 3,
  },
  submitBtnDisabled: {
    backgroundColor: '#f1f5f9',
    borderColor: '#e2e8f0',
    shadowOpacity: 0,
    elevation: 0,
  },
  submitBtnText: {
    fontSize: 13,
    fontWeight: '800',
    color: '#ffffff',
    letterSpacing: 0.25,
  },
  submitBtnTextDisabled: {
    color: '#94a3b8',
  },
});
