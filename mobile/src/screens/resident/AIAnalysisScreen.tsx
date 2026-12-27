import React, { useEffect, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  analyzeReportImage,
  isVideoUrl,
  getMediaThumbnailUrl,
  formatManagementLevel,
} from '../../api';
import {
  View,
  Alert,
  Text,
  TextInput,
  TouchableOpacity,
  ScrollView,
  Image,
  StyleSheet,
  ActivityIndicator,
  StatusBar,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { ReportDraft } from '../../types';

const LOW_CONFIDENCE_THRESHOLD = 70;

const AI_STEPS = [
  'Tải ảnh lên hệ thống',
  'Tiền xử lý hình ảnh',
  'Nhận diện đối tượng bằng AI',
  'Phân loại danh mục sự cố',
  'Đánh giá mức độ nghiêm trọng',
  'Hoàn tất — Kết quả sẵn sàng',
];

interface Props {
  navigate: (s: string) => void;
  goBack: () => void;
  draft: ReportDraft;
  setDraft: (d: ReportDraft) => void;
}

export default function AIAnalysisScreen({ navigate, goBack, draft, setDraft }: Props) {
  const [currentStep, setCurrentStep] = useState(0);
  const [done, setDone] = useState(false);
  const [confidence, setConfidence] = useState(0);
  const [isInvalidImage, setIsInvalidImage] = useState(false);

useEffect(() => {
  let mounted = true;

  const analyzeImage = async () => {
    try {
      setCurrentStep(0);
      setConfidence(0);
      setDone(false);
      setIsInvalidImage(false);

      // Step 1: lấy access token
      const accessToken = await AsyncStorage.getItem('accessToken');

      if (!accessToken) {
        throw new Error('Phiên đăng nhập đã hết. Vui lòng đăng nhập lại.');
      }

      // Lấy ảnh/video đầu tiên để phân tích
      // Normalize .mov → .mp4 vì backend chỉ hỗ trợ mp4, không hỗ trợ .mov (QuickTime)
      let imageUrl = draft.imageUrls?.[0];

      if (!imageUrl) {
        throw new Error('Không tìm thấy ảnh/video để phân tích.');
      }

      // Cloudinary hỗ trợ convert format qua URL: đổi đuôi .mov → .mp4
      if (imageUrl.toLowerCase().endsWith('.mov')) {
        imageUrl = imageUrl.slice(0, -4) + '.mp4';
        console.log('🔄 Converted .mov → .mp4:', imageUrl);
      }


      console.log('🤖 START AI ANALYSIS');
      console.log('🖼️ Image URL:', imageUrl);

      // UI progress - bước upload
      if (mounted) {
        setCurrentStep(0);
      }

      await new Promise((resolve) => setTimeout(resolve, 500));

      // UI progress - preprocessing
      if (mounted) {
        setCurrentStep(1);
      }

      await new Promise((resolve) => setTimeout(resolve, 500));

      // UI progress - AI
      if (mounted) {
        setCurrentStep(2);
      }

      console.log('🤖 Calling analyzeReportImage...');

      // V52: Truyền kèm tọa độ GPS đã chọn ở Bước 2 để BE đối chiếu PostGIS & phân cấp quản lý
      const coords =
        draft.location &&
        Number.isFinite(draft.location.lat) &&
        Number.isFinite(draft.location.lng)
          ? {
              latitude: draft.location.lat,
              longitude: draft.location.lng,
            }
          : undefined;

      // GỌI AI BACKEND THẬT
      const result = await analyzeReportImage(
        imageUrl,
        accessToken,
        coords
      );

      console.log('✅ AI RESULT:', result);

      if (!mounted) return;

      // Progress animation đến 100%
      setCurrentStep(3);

      await new Promise((resolve) => setTimeout(resolve, 300));

      setCurrentStep(4);

      setConfidence(result.confidenceScore);

      await new Promise((resolve) => setTimeout(resolve, 300));

      setCurrentStep(5);

      // Trích xuất danh sách subCategoryIds (hỗ trợ cả 1 hoặc nhiều ID)
      const subCatIds: string[] = [];
      if (Array.isArray(result.subCategoryIds) && result.subCategoryIds.length > 0) {
        subCatIds.push(...result.subCategoryIds.filter(Boolean));
      } else if (result.subCategoryId) {
        subCatIds.push(result.subCategoryId);
      }

      // Trích xuất danh sách subCategoryNames (hỗ trợ cả 1 hoặc nhiều tên)
      const subCatNames: string[] = [];
      if (Array.isArray(result.subCategoryNames) && result.subCategoryNames.length > 0) {
        subCatNames.push(...result.subCategoryNames.filter(Boolean));
      } else if (result.subCategoryName) {
        subCatNames.push(result.subCategoryName);
      } else if (Array.isArray((result as any).subCategories)) {
        (result as any).subCategories.forEach((sc: any) => {
          const name = sc.name || sc.subCategoryName;
          if (name && !subCatNames.includes(name)) subCatNames.push(name);
        });
      }

      const effectiveSubCatId = subCatIds[0] || null;
      const effectiveSubCatName = subCatNames[0] || null;
      const effectivePriority = (result.priority || (result as any).severity || 'LOW').toUpperCase();

      // Kiểm tra nếu AI xác định ảnh KHÔNG hợp lệ (isValidIssue === false hoặc không có danh mục sự cố nào)
      const invalidIssue =
        result.isValidIssue === false || subCatIds.length === 0;

      setIsInvalidImage(invalidIssue);

      // Lưu kết quả AI vào draft (lưu đầy đủ danh sách subCategoryIds và subCategoryNames)
      setDraft({
        ...draft,
        aiAnalysis: {
          ...result,
          isValidIssue: !invalidIssue,
          subCategoryId: effectiveSubCatId || undefined,
          subCategoryName: effectiveSubCatName,
          subCategoryIds: subCatIds,
          subCategoryNames: subCatNames,
          categoryName: invalidIssue
            ? 'Ảnh không hợp lệ / Không phải sự cố đô thị'
            : result.categoryName ||
              (subCatNames.length > 0 ? subCatNames.join(', ') : 'Sự cố hạ tầng'),
          priority: effectivePriority,
          severity: effectivePriority,
          resolvedProvince: result.resolvedProvince ?? null,
          resolvedWard: result.resolvedWard ?? null,
          matchedJurisdictions: Array.isArray(result.matchedJurisdictions)
            ? result.matchedJurisdictions
            : [],
        },
        userCategoryId: invalidIssue ? null : result.categoryId || effectiveSubCatId || null,
        userSubCategoryId: invalidIssue ? null : effectiveSubCatId,
        userSubCategoryIds: invalidIssue ? [] : subCatIds,
        userSubCategoryNames: invalidIssue ? [] : subCatNames,
        userDescription: invalidIssue ? '' : draft.userDescription || result.description || '',
      });

      setDone(true);

      if (invalidIssue) {
        Alert.alert(
          'Ảnh không hợp lệ',
          result.description ||
            'Hệ thống AI không ghi nhận sự cố hư hỏng cơ sở hạ tầng hay môi trường đô thị trong bức ảnh này. Vui lòng chụp hoặc chọn lại ảnh hiện trường sự cố thực tế.',
          [
            {
              text: 'Chọn lại ảnh khác',
              onPress: goBack,
            },
            {
              text: 'Xem chi tiết',
              style: 'cancel',
            },
          ]
        );
      }

    } catch (error) {
      console.error('❌ AI ANALYSIS ERROR:', error);

      if (!mounted) return;

      // Có thể xử lý UI error sau
      setCurrentStep(0);

      Alert.alert(
        'Phân tích ảnh gián đoạn',
        error instanceof Error ? error.message : 'Hệ thống AI không thể nhận diện ảnh lúc này. Bạn vẫn có thể tiếp tục chọn danh mục sự cố thủ công.'
      );
    }
  };

  analyzeImage();

  return () => {
    mounted = false;
  };
}, []);

  const handleNext = () => {
    navigate('review-draft');
  };

  return (
    <View style={styles.container}>
      <StatusBar barStyle="dark-content" />
      <View style={styles.topAccentBar} />

      {/* Top Bar */}
      <View style={styles.topBar}>
        <TouchableOpacity
          style={[styles.backBtn, !done && { opacity: 0.4 }]}
          disabled={!done}
          onPress={goBack}
        >
          <Ionicons name="arrow-back" size={20} color="#0f172a" />
        </TouchableOpacity>
        <Text style={styles.topBarTitle}>Tạo báo cáo (Bước 3/4)</Text>
        <View style={{ width: 36 }} />
      </View>

      {/* Step Header */}
      <View style={styles.stepHeader}>
        <View style={styles.stepTrack}>
          <View style={[styles.stepFill, { width: '75%' }]} />
        </View>
        <View style={styles.stepTextRow}>
          <Text style={styles.stepBadgeText}>BƯỚC 03</Text>
          <Text style={styles.stepTitleText}>PHÂN TÍCH BẰNG AI</Text>
        </View>
      </View>

      <ScrollView style={styles.scrollArea} showsVerticalScrollIndicator={false}>
        <View style={styles.contentPadding}>
          {/* Scan Image Preview */}
          <View style={styles.scanImageCard}>
            {draft.imageUrls[0] ? (
              <Image
                source={{ uri: getMediaThumbnailUrl(draft.imageUrls[0]) }}
                style={styles.scanImage}
              />
            ) : null}
            {isVideoUrl(draft.imageUrls[0]) ? (
              <View
                style={{
                  position: 'absolute',
                  bottom: 12,
                  left: 12,
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: 4,
                  backgroundColor: 'rgba(15, 23, 42, 0.8)',
                  paddingHorizontal: 8,
                  paddingVertical: 4,
                  borderRadius: 6,
                  zIndex: 5,
                }}
              >
                <Ionicons name="videocam" size={13} color="#ffffff" />
                <Text style={{ fontSize: 10, fontWeight: '800', color: '#ffffff' }}>
                  VIDEO HIỆN TRƯỜNG
                </Text>
              </View>
            ) : null}
            <View style={styles.imageOverlay} />

            {!done ? (
              <View style={styles.scanningOverlay}>
                <ActivityIndicator size="large" color="#f97316" />
                <Text style={styles.scanningText}>
                  {AI_STEPS[currentStep] || 'Đang quét phân tích...'}
                </Text>
              </View>
            ) : isInvalidImage ? (
              <View style={[styles.doneBadgeTag, { backgroundColor: '#dc2626' }]}>
                <Ionicons name="close-circle" size={16} color="#ffffff" />
                <Text style={styles.doneBadgeText}>ẢNH KHÔNG HỢP LỆ</Text>
              </View>
            ) : (
              <View style={styles.doneBadgeTag}>
                <Ionicons name="checkmark-circle" size={16} color="#ffffff" />
                <Text style={styles.doneBadgeText}>AI ĐÃ PHÂN TÍCH</Text>
              </View>
            )}
          </View>

          {/* Loading Confidence Bar */}
          {!done ? (
            <View style={styles.card}>
              <View style={styles.confidenceHeader}>
                <Text style={styles.confidenceTitle}>Tính toán độ tin cậy...</Text>
                <Text style={styles.confidenceScoreText}>
                  {Math.round(confidence)}%
                </Text>
              </View>
              <View style={styles.progressBarTrack}>
                <View
                  style={[
                    styles.progressBarFill,
                    { width: `${Math.round(confidence)}%` },
                  ]}
                />
              </View>
            </View>
          ) : null}

          {/* AI Result Card */}
          {done && isInvalidImage ? (
            <View
              style={[
                styles.resultCard,
                {
                  borderColor: '#fca5a5',
                  backgroundColor: '#fef2f2',
                },
              ]}
            >
              <View
                style={[
                  styles.resultHeader,
                  {
                    borderBottomColor: '#fecaca',
                    backgroundColor: '#fee2e2',
                  },
                ]}
              >
                <Ionicons name="warning" size={20} color="#dc2626" />
                <Text style={[styles.resultTitle, { color: '#991b1b' }]}>
                  ẢNH KHÔNG PHẢI SỰ CỐ ĐÔ THỊ
                </Text>
              </View>

              <View style={{ padding: 16, gap: 12 }}>
                <Text
                  style={{
                    fontSize: 13,
                    fontWeight: '700',
                    color: '#991b1b',
                    lineHeight: 19,
                  }}
                >
                  Hệ thống AI từ chối tiếp nhận hình ảnh này vì không phát hiện sự cố hạ tầng hoặc môi trường đô thị hợp lệ.
                </Text>

                <View
                  style={{
                    backgroundColor: '#ffffff',
                    borderWidth: 1,
                    borderColor: '#fecaca',
                    borderRadius: 12,
                    padding: 12,
                    gap: 4,
                  }}
                >
                  <Text style={{ fontSize: 11, fontWeight: '800', color: '#dc2626' }}>
                    Nhận xét từ AI Vision:
                  </Text>
                  <Text style={{ fontSize: 13, color: '#1e293b', lineHeight: 19 }}>
                    {draft.aiAnalysis?.description ||
                      'Không ghi nhận sự cố hư hỏng cơ sở hạ tầng hay môi trường đô thị trong ảnh.'}
                  </Text>
                </View>

                <Text style={{ fontSize: 12, color: '#7f1d1d', lineHeight: 18 }}>
                  Lưu ý: Vui lòng chụp trực tiếp hoặc chọn ảnh rõ nét hiện trường sự cố thực tế (ổ gà, ngập nước, cây đổ, đèn đường hỏng, rác thải...) để tiếp tục tạo báo cáo.
                </Text>
              </View>
            </View>
          ) : done ? (
            <View style={styles.resultCard}>
              <View style={styles.resultHeader}>
                <Ionicons name="sparkles" size={18} color="#f97316" />
                <Text style={styles.resultTitle}>KẾT QUẢ PHÂN TÍCH AI</Text>
                <View
                  style={[
                    styles.confidenceBadge,
                    (draft.aiAnalysis?.confidenceScore ?? 0) < LOW_CONFIDENCE_THRESHOLD && {
                      backgroundColor: '#fef3c7',
                      borderColor: '#f59e0b',
                    },
                  ]}
                >
                  <Text
                    style={[
                      styles.confidenceBadgeText,
                      (draft.aiAnalysis?.confidenceScore ?? 0) < LOW_CONFIDENCE_THRESHOLD && {
                        color: '#b45309',
                      },
                    ]}
                  >
                    {Math.round(draft.aiAnalysis?.confidenceScore ?? 0)}% tin cậy
                  </Text>
                </View>
              </View>

              {(draft.aiAnalysis?.confidenceScore ?? 0) < LOW_CONFIDENCE_THRESHOLD ? (
                <View
                  style={{
                    marginHorizontal: 16,
                    marginTop: 12,
                    padding: 12,
                    backgroundColor: '#fffbeb',
                    borderWidth: 1,
                    borderColor: '#fcd34d',
                    borderRadius: 12,
                    flexDirection: 'row',
                    alignItems: 'flex-start',
                    gap: 10,
                  }}
                >
                  <Ionicons name="warning" size={18} color="#d97706" style={{ marginTop: 1 }} />
                  <View style={{ flex: 1, gap: 2 }}>
                    <Text style={{ fontSize: 12, fontWeight: '800', color: '#92400e' }}>
                      Độ tin cậy nhận diện thấp ({Math.round(draft.aiAnalysis?.confidenceScore ?? 0)}% &lt; 70%)
                    </Text>
                    <Text style={{ fontSize: 11, color: '#b45309', lineHeight: 16 }}>
                      Hình ảnh chưa thật sự rõ nét hoặc góc chụp khó nhận diện. Vui lòng kiểm tra kỹ và chỉnh sửa lại Danh mục / Mô tả ở bước tiếp theo.
                    </Text>
                  </View>
                </View>
              ) : null}

              {/* V52: Ngữ cảnh khu vực ghi nhận sự cố (thân thiện với người dân, khử trùng lặp zoneId) */}
              {(() => {
                const resolvedAddr = [
                  draft.aiAnalysis?.resolvedWard,
                  draft.aiAnalysis?.resolvedProvince,
                ]
                  .filter(Boolean)
                  .join(', ');
                const rawJurisdictions = Array.isArray(draft.aiAnalysis?.matchedJurisdictions)
                  ? draft.aiAnalysis.matchedJurisdictions
                  : [];

                const normalizeZoneText = (s?: string | null) =>
                  String(s || '')
                    .trim()
                    .toLowerCase()
                    .replace(/^(phường|p\.|xã|x\.|thị trấn|tt\.)\s+/i, '')
                    .replace(/\s+/g, ' ');

                const levelRank = (lv?: string | null) => {
                  const u = String(lv || '').trim().toUpperCase();
                  if (u === 'CITY') return 3;
                  if (u === 'THIRD_PARTY') return 2;
                  if (u === 'WARD') return 1;
                  return 0;
                };

                // Khử trùng lặp theo zoneId / zoneName (BE có thể trả nhiều dòng cùng 1 zoneId cho nhiều danh mục)
                const dedupedMap = new Map<
                  string,
                  { key: string; zoneName: string; managementLevel: string }
                >();
                let highestLevel = '';

                rawJurisdictions.forEach((j: any, idx: number) => {
                  const zName = String(j?.zoneName || j?.name || '').trim();
                  const lv = String(
                    j?.managementLevel || j?.level || j?.jurisdictionLevel || ''
                  )
                    .trim()
                    .toUpperCase();
                  if (levelRank(lv) > levelRank(highestLevel)) {
                    highestLevel = lv;
                  }
                  if (!zName) return;

                  const dedupeKey = String(j?.zoneId || normalizeZoneText(zName) || idx);
                  const existing = dedupedMap.get(dedupeKey);
                  if (!existing || levelRank(lv) > levelRank(existing.managementLevel)) {
                    dedupedMap.set(dedupeKey, {
                      key: dedupeKey,
                      zoneName: zName,
                      managementLevel: lv || existing?.managementLevel || '',
                    });
                  }
                });

                const normWard = normalizeZoneText(draft.aiAnalysis?.resolvedWard);
                // Chỉ hiện chip tuyến đường / khu vực đặc thù khác với tên Phường đã hiện ở dòng địa chỉ
                const specificZones = Array.from(dedupedMap.values()).filter(
                  (item) => !normWard || normalizeZoneText(item.zoneName) !== normWard
                );

                const friendlyLevelLabel = (() => {
                  if (highestLevel === 'CITY') return 'Cấp Thành phố';
                  if (highestLevel === 'THIRD_PARTY') return 'Đơn vị chuyên trách';
                  if (highestLevel === 'WARD') return 'Cấp Phường / Xã';
                  return formatManagementLevel(highestLevel);
                })();

                if (!resolvedAddr && specificZones.length === 0 && !friendlyLevelLabel) {
                  return null;
                }

                return (
                  <View
                    style={{
                      marginHorizontal: 16,
                      marginTop: 12,
                      padding: 12,
                      backgroundColor: '#f8fafc',
                      borderWidth: 1,
                      borderColor: '#e2e8f0',
                      borderRadius: 12,
                      gap: 6,
                    }}
                  >
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                      <Ionicons name="location" size={14} color="#ea580c" />
                      <Text style={{ fontSize: 11, fontWeight: '800', color: '#475569', flex: 1 }}>
                        Khu vực ghi nhận sự cố
                      </Text>
                      {friendlyLevelLabel ? (
                        <View
                          style={{
                            paddingHorizontal: 8,
                            paddingVertical: 2,
                            borderRadius: 999,
                            backgroundColor:
                              highestLevel === 'CITY'
                                ? '#fff7ed'
                                : highestLevel === 'THIRD_PARTY'
                                ? '#f5f3ff'
                                : '#ecfdf5',
                            borderWidth: 1,
                            borderColor:
                              highestLevel === 'CITY'
                                ? '#fed7aa'
                                : highestLevel === 'THIRD_PARTY'
                                ? '#ddd6fe'
                                : '#a7f3d0',
                          }}
                        >
                          <Text
                            style={{
                              fontSize: 10,
                              fontWeight: '700',
                              color:
                                highestLevel === 'CITY'
                                  ? '#c2410c'
                                  : highestLevel === 'THIRD_PARTY'
                                  ? '#6d28d9'
                                  : '#047857',
                            }}
                          >
                            {friendlyLevelLabel}
                          </Text>
                        </View>
                      ) : null}
                    </View>

                    {resolvedAddr ? (
                      <Text style={{ fontSize: 13, fontWeight: '700', color: '#0f172a' }}>
                        {resolvedAddr}
                      </Text>
                    ) : null}

                    {specificZones.length > 0 ? (
                      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 2 }}>
                        {specificZones.slice(0, 3).map((item, idx) => (
                          <View
                            key={`${item.key}-${idx}`}
                            style={{
                              flexDirection: 'row',
                              alignItems: 'center',
                              gap: 4,
                              paddingHorizontal: 8,
                              paddingVertical: 3,
                              borderRadius: 6,
                              backgroundColor: '#ffffff',
                              borderWidth: 1,
                              borderColor: '#cbd5e1',
                            }}
                          >
                            <Ionicons name="map-outline" size={11} color="#64748b" />
                            <Text style={{ fontSize: 11, fontWeight: '600', color: '#334155' }}>
                              {item.zoneName}
                            </Text>
                          </View>
                        ))}
                      </View>
                    ) : null}
                  </View>
                );
              })()}

              <View style={styles.resultRowsList}>
                {/* 1. Danh mục sự cố (hỗ trợ cả 1 hoặc nhiều danh mục AI nhận diện) */}
                {(() => {
                  const names: string[] = [];
                  if (
                    Array.isArray(draft.aiAnalysis?.subCategoryNames) &&
                    draft.aiAnalysis.subCategoryNames.length > 0
                  ) {
                    names.push(...draft.aiAnalysis.subCategoryNames.filter(Boolean));
                  } else if (draft.aiAnalysis?.subCategoryName) {
                    names.push(draft.aiAnalysis.subCategoryName);
                  } else if (draft.aiAnalysis?.categoryName) {
                    names.push(draft.aiAnalysis.categoryName);
                  }

                  const parentCatName = draft.aiAnalysis?.categoryName?.trim();
                  const hasDistinctParentCat =
                    Boolean(parentCatName) &&
                    names.length > 0 &&
                    !names.some((n) => n.trim().toLowerCase() === parentCatName?.toLowerCase()) &&
                    parentCatName !== names.join(', ');

                  if (names.length > 1 && !hasDistinctParentCat) {
                    return (
                      <View style={styles.multiSubCatBlock}>
                        <View style={styles.multiSubCatHeader}>
                          <Text style={styles.rowLabel}>
                            Danh mục sự cố ({names.length} mục nhận diện)
                          </Text>
                          <View style={styles.multiBadgeTag}>
                            <Text style={styles.multiBadgeText}>ĐA LĨNH VỰC</Text>
                          </View>
                        </View>
                        <View style={styles.subCatChipsWrap}>
                          {names.map((n, idx) => (
                            <View key={idx} style={styles.subCatChip}>
                              <Ionicons name="pricetag" size={12} color="#ea580c" />
                              <Text style={styles.subCatChipText}>{n}</Text>
                            </View>
                          ))}
                        </View>
                      </View>
                    );
                  }

                  return (
                    <>
                      <View style={styles.resultRow}>
                        <Text style={styles.rowLabel}>Danh mục sự cố</Text>
                        <Text style={[styles.rowValue, { color: '#0f172a' }]}>
                          {parentCatName ||
                            names[0] ||
                            draft.aiAnalysis?.categoryId ||
                            'Chưa xác định'}
                        </Text>
                      </View>

                      {/* 2. Chi tiết sự cố (chỉ hiển thị khi khác với Danh mục sự cố để tránh trùng lặp) */}
                      {hasDistinctParentCat && names.length === 1 ? (
                        <View style={styles.resultRow}>
                          <Text style={styles.rowLabel}>Chi tiết sự cố</Text>
                          <Text style={[styles.rowValue, { color: '#ea580c' }]}>
                            {names[0]}
                          </Text>
                        </View>
                      ) : hasDistinctParentCat && names.length > 1 ? (
                        <View style={styles.multiSubCatBlock}>
                          <View style={styles.multiSubCatHeader}>
                            <Text style={styles.rowLabel}>
                              Chi tiết sự cố ({names.length} mục nhận diện)
                            </Text>
                            <View style={styles.multiBadgeTag}>
                              <Text style={styles.multiBadgeText}>ĐA LĨNH VỰC</Text>
                            </View>
                          </View>
                          <View style={styles.subCatChipsWrap}>
                            {names.map((n, idx) => (
                              <View key={idx} style={styles.subCatChip}>
                                <Ionicons name="pricetag" size={12} color="#ea580c" />
                                <Text style={styles.subCatChipText}>{n}</Text>
                              </View>
                            ))}
                          </View>
                        </View>
                      ) : null}
                    </>
                  );
                })()}

                {/* 3. Mức độ ưu tiên (priority) */}
                <View style={styles.resultRow}>
                  <Text style={styles.rowLabel}>Ưu tiên xử lý</Text>
                  {(() => {
                    const prio = (draft.aiAnalysis?.priority || draft.aiAnalysis?.severity || 'LOW').toUpperCase();
                    const prioMap: Record<string, { label: string; bg: string; border: string; text: string }> = {
                      LOW: { label: 'Thấp', bg: '#f1f5f9', border: '#e2e8f0', text: '#475569' },
                      MEDIUM: { label: 'Trung bình', bg: '#fffbeb', border: '#fde68a', text: '#b45309' },
                      NORMAL: { label: 'Trung bình', bg: '#fffbeb', border: '#fde68a', text: '#b45309' },
                      HIGH: { label: 'Cao', bg: '#fff7ed', border: '#fed7aa', text: '#c2410c' },
                      CRITICAL: { label: 'Khẩn cấp', bg: '#fef2f2', border: '#fecaca', text: '#b91c1c' },
                      URGENT: { label: 'Khẩn cấp', bg: '#fef2f2', border: '#fecaca', text: '#b91c1c' },
                    };
                    const badge = prioMap[prio] || {
                      label: prio || 'Không xác định',
                      bg: '#f8fafc',
                      border: '#e2e8f0',
                      text: '#475569',
                    };
                    return (
                      <View style={{ backgroundColor: badge.bg, borderWidth: 1, borderColor: badge.border, paddingHorizontal: 8, paddingVertical: 3, borderRadius: 6 }}>
                        <Text style={{ fontSize: 11, fontWeight: '800', color: badge.text }}>
                          {badge.label}
                        </Text>
                      </View>
                    );
                  })()}
                </View>

                {/* 4. Lý do đánh giá ưu tiên (nếu có) */}
                {draft.aiAnalysis?.priorityReasoning ? (
                  <View
                    style={[
                      styles.descBlock,
                      {
                        borderBottomWidth: 1,
                        borderBottomColor: '#f1f5f9',
                      },
                    ]}
                  >
                    <Text style={styles.descLabel}>Lý do đánh giá ưu tiên:</Text>
                    <Text
                      style={{
                        fontSize: 13,
                        color: '#334155',
                        lineHeight: 19,
                        fontWeight: '500',
                      }}
                    >
                      {draft.aiAnalysis.priorityReasoning}
                    </Text>
                  </View>
                ) : null}

                {/* 5. Mô tả AI đề xuất */}
                <View style={styles.descBlock}>
                  <Text style={styles.descLabel}>Mô tả AI đề xuất:</Text>
                  <Text style={styles.descContent}>
                    {draft.aiAnalysis?.description || 'Không có mô tả.'}
                  </Text>
                </View>
              </View>
            </View>
          ) : null}
        </View>
      </ScrollView>

      {/* Footer CTA Next / Retry Photo */}
      {done ? (
        <View style={styles.footerContainer}>
          {isInvalidImage ? (
            <TouchableOpacity
              style={[styles.nextBtn, { backgroundColor: '#dc2626', shadowColor: '#dc2626' }]}
              onPress={goBack}
              activeOpacity={0.85}
            >
              <Ionicons name="camera-reverse-outline" size={19} color="#ffffff" />
              <Text style={styles.nextBtnText}>CHỤP / CHỌN LẠI ẢNH HIỆN TRƯỜNG</Text>
            </TouchableOpacity>
          ) : (
            <TouchableOpacity
              style={styles.nextBtn}
              onPress={handleNext}
              activeOpacity={0.85}
            >
              <Text style={styles.nextBtnText}>KIỂM TRA & XÁC NHẬN BÁO CÁO</Text>
              <Ionicons name="arrow-forward" size={18} color="#ffffff" />
            </TouchableOpacity>
          )}
        </View>
      ) : null}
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
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 12,
    backgroundColor: '#ffffff',
    borderBottomWidth: 1,
    borderBottomColor: '#f1f5f9',
  },
  backBtn: {
    width: 36,
    height: 36,
    borderRadius: 12,
    backgroundColor: '#f8fafc',
    borderWidth: 1,
    borderColor: '#e2e8f0',
    justifyContent: 'center',
    alignItems: 'center',
  },
  topBarTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: '#0f172a',
  },
  stepHeader: {
    backgroundColor: '#ffffff',
    paddingHorizontal: 20,
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: '#f1f5f9',
  },
  stepTrack: {
    height: 4,
    backgroundColor: '#f1f5f9',
    borderRadius: 2,
    overflow: 'hidden',
  },
  stepFill: {
    height: '100%',
    backgroundColor: '#f97316',
  },
  stepTextRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 8,
  },
  stepBadgeText: {
    fontSize: 9,
    fontWeight: '800',
    color: '#ea580c',
    letterSpacing: 1,
  },
  stepTitleText: {
    fontSize: 16,
    fontWeight: '800',
    color: '#0f172a',
  },
  scrollArea: {
    flex: 1,
  },
  contentPadding: {
    paddingHorizontal: 20,
    paddingVertical: 16,
    gap: 16,
  },

  /* Scan Image Card */
  scanImageCard: {
    height: 180,
    borderRadius: 18,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: '#e2e8f0',
    position: 'relative',
  },
  scanImage: {
    width: '100%',
    height: '100%',
  },
  imageOverlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: 'rgba(15, 23, 42, 0.3)',
  },
  scanningOverlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: 'rgba(255, 255, 255, 0.85)',
    justifyContent: 'center',
    alignItems: 'center',
    gap: 10,
  },
  scanningText: {
    fontSize: 12,
    fontWeight: '800',
    color: '#ea580c',
    letterSpacing: 0.5,
  },
  doneBadgeTag: {
    position: 'absolute',
    bottom: 12,
    left: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#16a34a',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 8,
  },
  doneBadgeText: {
    fontSize: 10,
    fontWeight: '800',
    color: '#ffffff',
  },

  /* Card */
  card: {
    backgroundColor: '#ffffff',
    borderWidth: 1,
    borderColor: '#e2e8f0',
    borderRadius: 16,
    padding: 16,
    gap: 10,
    shadowColor: '#0f172a',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.03,
    shadowRadius: 6,
    elevation: 2,
  },
  confidenceHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  confidenceTitle: {
    fontSize: 12,
    color: '#64748b',
  },
  confidenceScoreText: {
    fontSize: 20,
    fontWeight: '800',
    color: '#ea580c',
  },
  progressBarTrack: {
    height: 8,
    backgroundColor: '#f1f5f9',
    borderRadius: 4,
    overflow: 'hidden',
  },
  progressBarFill: {
    height: '100%',
    backgroundColor: '#f97316',
    borderRadius: 4,
  },

  /* Result Card */
  resultCard: {
    backgroundColor: '#ffffff',
    borderWidth: 1,
    borderColor: 'rgba(249, 115, 22, 0.3)',
    borderRadius: 16,
    overflow: 'hidden',
    shadowColor: '#0f172a',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.03,
    shadowRadius: 6,
    elevation: 2,
  },
  resultHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(249, 115, 22, 0.08)',
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(249, 115, 22, 0.15)',
    gap: 8,
  },
  resultTitle: {
    fontSize: 12,
    fontWeight: '800',
    color: '#ea580c',
    flex: 1,
  },
  confidenceBadge: {
    backgroundColor: '#ffffff',
    borderWidth: 1,
    borderColor: 'rgba(249, 115, 22, 0.3)',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
  },
  confidenceBadgeText: {
    fontSize: 10,
    fontWeight: '800',
    color: '#ea580c',
  },
  resultRowsList: {
    paddingHorizontal: 16,
    paddingVertical: 8,
  },
  resultRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: '#f1f5f9',
  },
  rowLabel: {
    fontSize: 12,
    color: '#64748b',
  },
  rowValue: {
    fontSize: 13,
    fontWeight: '700',
  },
  chipHigh: {
    backgroundColor: '#fef2f2',
    borderWidth: 1,
    borderColor: '#fca5a5',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
  },
  chipHighText: {
    fontSize: 10,
    fontWeight: '800',
    color: '#dc2626',
  },
  chipDanger: {
    backgroundColor: 'rgba(249, 115, 22, 0.1)',
    borderWidth: 1,
    borderColor: 'rgba(249, 115, 22, 0.3)',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
  },
  chipDangerText: {
    fontSize: 10,
    fontWeight: '800',
    color: '#ea580c',
  },
  descBlock: {
    paddingVertical: 10,
    gap: 4,
  },
  descLabel: {
    fontSize: 11,
    fontWeight: '700',
    color: '#64748b',
  },
  descContent: {
    fontSize: 13,
    color: '#334155',
    lineHeight: 18,
    fontStyle: 'italic',
  },
  multiSubCatBlock: {
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: '#f1f5f9',
    gap: 8,
  },
  multiSubCatHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  multiBadgeTag: {
    backgroundColor: '#fff7ed',
    borderWidth: 1,
    borderColor: '#fed7aa',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 6,
  },
  multiBadgeText: {
    fontSize: 9,
    fontWeight: '800',
    color: '#c2410c',
    letterSpacing: 0.5,
  },
  subCatChipsWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  subCatChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#fff7ed',
    borderWidth: 1,
    borderColor: '#fed7aa',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 8,
  },
  subCatChipText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#c2410c',
  },


  /* Footer CTA */
  footerContainer: {
    backgroundColor: '#ffffff',
    borderTopWidth: 1,
    borderTopColor: '#f1f5f9',
    paddingHorizontal: 20,
    paddingTop: 12,
    paddingBottom: 24,
  },
  nextBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#f97316',
    borderRadius: 16,
    paddingVertical: 16,
    gap: 8,
    shadowColor: '#f97316',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.3,
    shadowRadius: 8,
    elevation: 4,
  },
  nextBtnText: {
    fontSize: 15,
    fontWeight: '800',
    color: '#ffffff',
    letterSpacing: 0.8,
  },
});
