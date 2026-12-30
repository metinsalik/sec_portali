import React, { useState, useEffect, useRef } from 'react';
import {
  X,
  Calendar,
  FileText,
  CheckCircle2,
  AlertTriangle,
  UploadCloud,
  ShieldCheck,
  Trash2,
  Loader2,
  Wrench,
  FileSearch,
  Sparkles,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import toast from 'react-hot-toast';
import {
  type FacilityOption,
  type ImprovementPeriodicReport,
  type ImprovementFileAttachment,
  extractPeriodicEquipment,
  composePeriodicNotes,
} from './types';
import { uploadImprovementFiles } from './ImprovementMediaManager';

const API = import.meta.env.VITE_API_URL || '';

interface PeriodicReportModalProps {
  sheetType: string;
  sheetTitle: string;
  facilities: FacilityOption[];
  defaultFacilityId?: string;
  reportToEdit?: ImprovementPeriodicReport | null;
  onClose: () => void;
  onSuccess: (savedReport: ImprovementPeriodicReport) => void;
  onRequestAddFinding?: (facilityId: string, reportId: string, equipmentName?: string) => void;
}

export const PeriodicReportModal: React.FC<PeriodicReportModalProps> = ({
  sheetType,
  sheetTitle,
  facilities,
  defaultFacilityId,
  reportToEdit,
  onClose,
  onSuccess,
  onRequestAddFinding,
}) => {
  const isEditing = !!reportToEdit;
  const isCustomEquipmentSheet = sheetType === 'DIGER_MEKANIK_EKIPMANLAR';
  const initialFacility =
    defaultFacilityId && defaultFacilityId !== 'ALL'
      ? defaultFacilityId
      : reportToEdit?.facilityId || facilities[0]?.id || '';

  const parsedInitialNotes = extractPeriodicEquipment(reportToEdit?.notes);

  const toDateInputVal = (d?: string | null) => {
    if (!d) return '';
    try {
      return new Date(d).toISOString().split('T')[0];
    } catch {
      return '';
    }
  };

  const toDateTimeInputVal = (d?: string | null) => {
    if (!d) return '';
    try {
      const dt = new Date(d);
      return dt.toISOString().slice(0, 16);
    } catch {
      return '';
    }
  };

  const todayStr = new Date().toISOString().split('T')[0];

  const [equipmentName, setEquipmentName] = useState(parsedInitialNotes.equipmentName);
  const [formData, setFormData] = useState({
    facilityId: initialFacility,
    actionType: reportToEdit?.actionType || 'Periyodik Kontrol',
    inspectionDate: toDateInputVal(reportToEdit?.inspectionDate) || '',
    nextInspectionDate: toDateInputVal(reportToEdit?.nextInspectionDate) || '',
    reportNo: reportToEdit?.reportNo || '',
    reportDate: toDateInputVal(reportToEdit?.reportDate) || '',
    isgKatipId: reportToEdit?.isgKatipId || '',
    startDate: toDateTimeInputVal(reportToEdit?.startDate) || '',
    endDate: toDateTimeInputVal(reportToEdit?.endDate) || '',
    firmName: reportToEdit?.firmName || '',
    inspectorName: reportToEdit?.inspectorName || '',
    result: reportToEdit?.result || 'Uygun',
    notes: parsedInitialNotes.cleanNotes,
  });

  const [documents, setDocuments] = useState<ImprovementFileAttachment[]>(
    Array.isArray(reportToEdit?.documents) ? reportToEdit.documents : []
  );
  const [uploadingDoc, setUploadingDoc] = useState(false);
  const [parsingPdf, setParsingPdf] = useState(false);
  const [pdfParseStatus, setPdfParseStatus] = useState<{ type: 'success' | 'error'; message: string } | null>(null);
  const [parsedDeficiencies, setParsedDeficiencies] = useState<Array<{
    itemNo: number;
    rawText: string;
    finding: string;
    riskScore: string;
    selected: boolean;
  }>>([]);
  const [loading, setLoading] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const autoPdfInputRef = useRef<HTMLInputElement>(null);

  // 1 Yıl Kuralı: Kullanıcı Gerçekleşme Tarihi girdiğinde Sonraki Kontrol Tarihi otomatik +1 yıl olur
  useEffect(() => {
    if (!isEditing) {
      if (!formData.inspectionDate) {
        setFormData((prev) => (prev.nextInspectionDate ? { ...prev, nextInspectionDate: '' } : prev));
        return;
      }
      const baseDate = new Date(formData.inspectionDate);
      if (!isNaN(baseDate.getTime())) {
        baseDate.setFullYear(baseDate.getFullYear() + 1);
        const nextDateStr = baseDate.toISOString().split('T')[0];
        setFormData((prev) => ({ ...prev, nextInspectionDate: nextDateStr }));
      }
    }
  }, [formData.inspectionDate, isEditing]);

  const applyParsedPdfData = (p: any) => {
    setFormData((prev) => ({
      ...prev,
      inspectionDate: p.inspectionDate || prev.inspectionDate,
      nextInspectionDate: p.nextInspectionDate || prev.nextInspectionDate,
      reportNo: p.reportNo || prev.reportNo,
      reportDate: p.reportDate || prev.reportDate,
      startDate: p.startDate || prev.startDate,
      endDate: p.endDate || prev.endDate,
      firmName: p.firmName || prev.firmName,
      inspectorName: p.inspectorName || prev.inspectorName,
      result: p.result || prev.result,
    }));

    if (Array.isArray(p.deficiencies) && p.deficiencies.length > 0) {
      setParsedDeficiencies(
        p.deficiencies.map((item: any) => ({
          itemNo: item.itemNo,
          rawText: item.rawText,
          finding: item.finding,
          riskScore: item.riskScore || 'Yüksek',
          selected: true,
        }))
      );
      const msg = `PDF okundu: Sonuç "${p.result}", ${p.deficiencies.length} adet uygunsuzluk bulgu olarak hazırlandı.`;
      setPdfParseStatus({ type: 'success', message: msg });
      toast.success(msg);
    } else {
      setParsedDeficiencies([]);
      const msg = `PDF okundu: Rapor bilgileri ve "${p.result}" sonucu dolduruldu.`;
      setPdfParseStatus({ type: 'success', message: msg });
      toast.success(msg);
    }
  };

  const parsePdfFromUrlAndAutofill = async (documentUrl: string) => {
    setParsingPdf(true);
    setPdfParseStatus(null);
    try {
      const token = localStorage.getItem('token');
      const res = await fetch(`${API}/api/operations/improvements/periodic-reports/parse-pdf`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: token ? `Bearer ${token}` : '',
        },
        body: JSON.stringify({ documentUrl, sheetTitle }),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok || !d.success || !d.data) {
        throw new Error(d.message || `Sunucu hatası (${res.status})`);
      }
      applyParsedPdfData(d.data);
    } catch (err: any) {
      const errMsg = 'PDF ayrıştırma hatası: ' + (err?.message || 'Hata');
      setPdfParseStatus({ type: 'error', message: errMsg });
      toast.error(errMsg);
    } finally {
      setParsingPdf(false);
    }
  };

  const parsePdfFileAndAutofill = async (pdfFile: File) => {
    setParsingPdf(true);
    setPdfParseStatus(null);
    try {
      const token = localStorage.getItem('token');
      const fd = new FormData();
      fd.append('file', pdfFile);
      fd.append('sheetTitle', sheetTitle);

      const res = await fetch(`${API}/api/operations/improvements/periodic-reports/parse-pdf`, {
        method: 'POST',
        headers: {
          Authorization: token ? `Bearer ${token}` : '',
        },
        body: fd,
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok || !d.success || !d.data) {
        throw new Error(d.message || `Sunucu hatası (${res.status})`);
      }

      applyParsedPdfData(d.data);
    } catch (err: any) {
      const errMsg = 'PDF ayrıştırma hatası: ' + (err?.message || 'Hata');
      setPdfParseStatus({ type: 'error', message: errMsg });
      toast.error(errMsg);
    } finally {
      setParsingPdf(false);
    }
  };

  const handleAutoReadPdfUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const pdfFile = e.target.files?.[0];
    e.target.value = '';
    if (!pdfFile) return;

    await parsePdfFileAndAutofill(pdfFile);

    const selectedFac = facilities.find((f) => f.id === formData.facilityId);
    setUploadingDoc(true);
    try {
      const uploaded = await uploadImprovementFiles(
        [pdfFile],
        formData.facilityId || 'periodic-reports',
        selectedFac?.shortName || selectedFac?.name || 'periodic-reports'
      );
      if (uploaded.length > 0) {
        setDocuments((prev) => [...prev, ...uploaded]);
      }
    } catch (err: any) {
      toast.error('PDF dosyası eklenemedi: ' + (err?.message || 'Hata'));
    } finally {
      setUploadingDoc(false);
    }
  };

  const handleReportFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const pickedFiles = e.target.files ? Array.from(e.target.files) : [];
    e.target.value = '';
    if (pickedFiles.length === 0) return;

    const firstPdf = pickedFiles.find((f) => f.name.toLowerCase().endsWith('.pdf'));
    if (firstPdf && !isEditing && !formData.reportNo) {
      await parsePdfFileAndAutofill(firstPdf);
    }

    const selectedFac = facilities.find((f) => f.id === formData.facilityId);
    setUploadingDoc(true);
    try {
      const uploaded = await uploadImprovementFiles(
        pickedFiles,
        formData.facilityId || 'periodic-reports',
        selectedFac?.shortName || selectedFac?.name || 'periodic-reports'
      );
      if (uploaded.length > 0) {
        setDocuments((prev) => [...prev, ...uploaded]);
        toast.success(`${uploaded.length} rapor dosyası eklendi.`);
      }
    } catch (err: any) {
      toast.error('Rapor dosyası yüklenemedi: ' + (err?.message || 'Hata'));
    } finally {
      setUploadingDoc(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formData.facilityId) {
      toast.error('Lütfen bir hastane / tesis seçin.');
      return;
    }
    if (!formData.inspectionDate) {
      toast.error('Lütfen periyodik kontrol gerçekleşme tarihini girin.');
      return;
    }
    if (isCustomEquipmentSheet && !equipmentName.trim()) {
      toast.error('Lütfen ekipman adını yazın (Örn: Hidrofor, Buhar Jeneratörü).');
      return;
    }

    setLoading(true);
    try {
      const token = localStorage.getItem('token');
      const url = isEditing
        ? `${API}/api/operations/improvements/periodic-reports/${reportToEdit.id}`
        : `${API}/api/operations/improvements/periodic-reports`;

      const method = isEditing ? 'PUT' : 'POST';

      const res = await fetch(url, {
        method,
        headers: {
          'Content-Type': 'application/json',
          Authorization: token ? `Bearer ${token}` : '',
        },
        body: JSON.stringify({
          ...formData,
          notes: composePeriodicNotes(equipmentName, formData.notes),
          documents,
          sheetType,
        }),
      });

      const d = await res.json();
      if (!res.ok || !d.success) {
        throw new Error(d.message || 'Rapor kaydedilemedi.');
      }

      const savedReport: ImprovementPeriodicReport = d.data;

      // PDF'ten okunan ve seçili olan uygunsuzlukları otomatik bulgu olarak oluştur
      const selectedFindings = parsedDeficiencies.filter((item) => item.selected && item.finding.trim());
      let createdFindingsCount = 0;
      if (selectedFindings.length > 0) {
        for (const item of selectedFindings) {
          const recRes = await fetch(`${API}/api/operations/improvements/records`, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: token ? `Bearer ${token}` : '',
            },
            body: JSON.stringify({
              facilityId: savedReport.facilityId,
              sheetType,
              finding: item.finding.trim(),
              riskScore: item.riskScore || 'Yüksek',
              status: 'Başlamadı',
              category: sheetTitle,
              equipmentName: equipmentName.trim() || undefined,
              recordDate: savedReport.inspectionDate || formData.inspectionDate,
              periodicReportId: savedReport.id,
              sourceReportNo: savedReport.reportNo || formData.reportNo || undefined,
              documents,
            }),
          });
          if (recRes.ok) {
            createdFindingsCount++;
          }
        }
      }

      if (createdFindingsCount > 0) {
        toast.success(`PK raporu ve ${createdFindingsCount} adet bulgu kaydedildi.`);
      } else {
        toast.success(isEditing ? 'Periyodik kontrol güncellendi.' : 'Periyodik kontrol raporu kaydedildi.');
      }

      onSuccess(savedReport);
      onClose();

      if (createdFindingsCount === 0 && savedReport.result === 'Uygun Değil' && onRequestAddFinding) {
        onRequestAddFinding(savedReport.facilityId, savedReport.id, equipmentName.trim() || undefined);
      }
    } catch (err: any) {
      toast.error('Hata: ' + err.message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto font-sans animate-in fade-in duration-150">
      <div className="bg-card text-card-foreground border rounded-2xl w-full max-w-2xl shadow-2xl overflow-hidden my-6">
        {/* Üst Başlık */}
        <div className="px-6 py-4 border-b flex items-center justify-between bg-muted/40">
          <div>
            <span className="text-[10px] font-bold tracking-wider text-muted-foreground uppercase">
              {sheetTitle}
            </span>
            <h3 className="text-lg font-bold text-foreground flex items-center gap-2">
              <ShieldCheck className="w-5 h-5 text-primary" />
              {isEditing ? 'Periyodik Kontrolü Düzenle' : 'Periyodik Kontrol / Rapor Ekle'}
            </h3>
            <p className="text-xs text-muted-foreground mt-0.5">
              Periyodik kontrol sonucunu (Uygun / Uygun Değil) girin, varsa rapor dosyasını ekleyin.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-muted-foreground hover:text-foreground hover:bg-muted transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-4 max-h-[78vh] overflow-y-auto text-sm">
          {/* PDF'ten Otomatik Doldur (Teknik Denetim vb.) */}
          {!isEditing && (
            <div className="p-3.5 rounded-xl border border-primary/30 bg-primary/5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="space-y-0.5">
                <div className="text-xs font-bold text-foreground flex items-center gap-1.5">
                  <Sparkles className="w-3.5 h-3.5 text-primary" />
                  PDF Raporundan Otomatik Doldur
                </div>
                <p className="text-[11px] text-muted-foreground">
                  Teknik Denetim PDF raporunu seçin; tarihler, rapor no, Uygun/Uygun Değil sonucu ve 6.1 uygunsuzluk maddeleri otomatik gelsin.
                </p>
              </div>
              <Button
                type="button"
                variant="default"
                size="sm"
                onClick={() => autoPdfInputRef.current?.click()}
                disabled={parsingPdf || uploadingDoc}
                className="h-8 text-xs font-bold shrink-0 gap-1.5"
              >
                {parsingPdf ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <FileSearch className="w-3.5 h-3.5" />
                )}
                {parsingPdf ? 'PDF Okunuyor...' : 'PDF Seç ve Oku'}
              </Button>
              <input
                ref={autoPdfInputRef}
                type="file"
                accept=".pdf"
                className="hidden"
                onChange={handleAutoReadPdfUpload}
              />
            </div>
          )}

          {pdfParseStatus && (
            <div
              className={`p-3 rounded-xl border text-xs flex items-center gap-2 ${
                pdfParseStatus.type === 'success'
                  ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-800 dark:text-emerald-200'
                  : 'border-red-500/40 bg-red-500/10 text-red-800 dark:text-red-200'
              }`}
            >
              {pdfParseStatus.type === 'success' ? (
                <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-600" />
              ) : (
                <AlertTriangle className="w-4 h-4 shrink-0 text-red-600" />
              )}
              <span>{pdfParseStatus.message}</span>
            </div>
          )}

          {/* 1. Satır: Hastane, İşlem Türü, Gerçekleşme Tarihi */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="text-xs font-semibold text-foreground block mb-1">
                Hastane / Tesis <span className="text-red-500">*</span>
              </label>
              <select
                value={formData.facilityId}
                onChange={(e) => setFormData({ ...formData, facilityId: e.target.value })}
                className="w-full h-9 px-3 rounded-lg border bg-background text-foreground text-xs outline-none cursor-pointer"
                required
              >
                <option value="">Seçiniz</option>
                {facilities.map((fac) => (
                  <option key={fac.id} value={fac.id}>
                    {fac.shortName || fac.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="text-xs font-semibold text-foreground block mb-1">İşlem Türü</label>
              <select
                value={formData.actionType}
                onChange={(e) => setFormData({ ...formData, actionType: e.target.value })}
                className="w-full h-9 px-3 rounded-lg border bg-background text-foreground text-xs outline-none cursor-pointer"
              >
                <option value="Periyodik Kontrol">Periyodik Kontrol</option>
                <option value="Ara Kontrol">Ara Kontrol</option>
                <option value="Bakım / Revizyon">Bakım / Revizyon</option>
              </select>
            </div>

            <div>
              <label className="text-xs font-semibold text-foreground block mb-1">
                Gerçekleşme Tarihi <span className="text-red-500">*</span>
              </label>
              <input
                type="date"
                value={formData.inspectionDate}
                onChange={(e) => setFormData({ ...formData, inspectionDate: e.target.value })}
                className="w-full h-9 px-3 rounded-lg border bg-background text-foreground text-xs outline-none tabular-nums"
              />
            </div>
          </div>

          {/* Ekipman Adı (Özellikle Kazan/Chiller/Klima dışı veya özel ekipmanlar için) */}
          <div className="p-3 rounded-xl border border-border/80 bg-muted/20">
            <label className="text-xs font-semibold text-foreground flex items-center gap-1.5 mb-1">
              <Wrench className="w-3.5 h-3.5 text-primary" />
              Ekipman Adı {isCustomEquipmentSheet ? <span className="text-red-500">*</span> : '(İsteğe Bağlı)'}
            </label>
            <input
              type="text"
              value={equipmentName}
              onChange={(e) => setEquipmentName(e.target.value)}
              required={isCustomEquipmentSheet}
              placeholder={
                isCustomEquipmentSheet
                  ? 'Örn: Hidrofor Grubu, Buhar Jeneratörü, Eşanjör, Kompresör...'
                  : 'Örn: Pano-1, Trafo-2, Kazan-1, Yangın Pompası...'
              }
              className="w-full h-9 px-3 rounded-lg border bg-background text-foreground text-xs outline-none"
            />
          </div>

          {/* 2. Satır: Sonraki Kontrol Tarihi, Rapor No, Yapan Firma/Kişi */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="text-xs font-semibold text-primary block mb-1 flex items-center gap-1">
                <Calendar className="w-3.5 h-3.5 text-primary" />
                Sonraki Kontrol Tarihi
              </label>
              <input
                type="date"
                value={formData.nextInspectionDate}
                onChange={(e) => setFormData({ ...formData, nextInspectionDate: e.target.value })}
                className="w-full h-9 px-3 rounded-lg border border-primary/50 bg-background text-foreground text-xs outline-none tabular-nums font-semibold"
              />
              <span className="text-[10px] text-muted-foreground block mt-0.5">
                {sheetTitle} periyodik kontrolü 1 yıl sürelidir.
              </span>
            </div>

            <div>
              <label className="text-xs font-semibold text-foreground block mb-1">Rapor No</label>
              <input
                type="text"
                placeholder="Örn: 26-1478-141"
                value={formData.reportNo}
                onChange={(e) => setFormData({ ...formData, reportNo: e.target.value })}
                className="w-full h-9 px-3 rounded-lg border bg-background text-foreground text-xs outline-none tabular-nums"
              />
            </div>

            <div>
              <label className="text-xs font-semibold text-foreground block mb-1">Yapan Firma / Kişi</label>
              <input
                type="text"
                placeholder="Örn: Test & Denetim Ltd."
                value={formData.firmName}
                onChange={(e) => setFormData({ ...formData, firmName: e.target.value })}
                className="w-full h-9 px-3 rounded-lg border bg-background text-foreground text-xs outline-none"
              />
            </div>
          </div>

          {/* 3. Satır: Sonuç (Uygun / Uygun Değil) & İSG-KATİP Sözleşme ID */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
            <div>
              <label className="text-xs font-semibold text-foreground block mb-1">
                Sonuç <span className="text-red-500">*</span>
              </label>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setFormData({ ...formData, result: 'Uygun' })}
                  className={`h-10 rounded-xl border font-bold text-xs flex items-center justify-center gap-2 transition-all cursor-pointer ${
                    formData.result === 'Uygun'
                      ? 'bg-emerald-500 text-white border-emerald-600 shadow-xs'
                      : 'bg-background text-muted-foreground border-border hover:bg-muted'
                  }`}
                >
                  <CheckCircle2 className="w-4 h-4" />
                  Uygun
                </button>

                <button
                  type="button"
                  onClick={() => setFormData({ ...formData, result: 'Uygun Değil' })}
                  className={`h-10 rounded-xl border font-bold text-xs flex items-center justify-center gap-2 transition-all cursor-pointer ${
                    formData.result === 'Uygun Değil'
                      ? 'bg-red-600 text-white border-red-700 shadow-xs'
                      : 'bg-background text-muted-foreground border-border hover:bg-muted'
                  }`}
                >
                  <AlertTriangle className="w-4 h-4" />
                  Uygun Değil
                </button>
              </div>
            </div>

            <div>
              <label className="text-xs font-semibold text-foreground block mb-1">İSG-KATİP Sözleşme ID</label>
              <input
                type="text"
                placeholder="Örn: 27058219"
                value={formData.isgKatipId}
                onChange={(e) => setFormData({ ...formData, isgKatipId: e.target.value })}
                className="w-full h-10 px-3 rounded-xl border bg-background text-foreground text-xs outline-none tabular-nums"
              />
            </div>
          </div>

          {formData.result === 'Uygun Değil' && parsedDeficiencies.length === 0 && (
            <div className="p-3 rounded-xl border border-amber-500/40 bg-amber-500/10 text-amber-900 dark:text-amber-200 text-xs flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
              <span>
                Sonuç <strong>Uygun Değil</strong> olarak işaretlendi. Kaydettikten sonra uygun olmayan maddeleri bulgu olarak girmeniz için uyarı açılacaktır.
              </span>
            </div>
          )}

          {/* PDF'ten Okunan Uygunsuzluklar (Bulgu Önizleme) */}
          {parsedDeficiencies.length > 0 && (
            <div className="p-3.5 rounded-xl border border-red-500/30 bg-red-500/5 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <div className="text-xs font-bold text-red-700 dark:text-red-400 flex items-center gap-1.5">
                  <AlertTriangle className="w-4 h-4 shrink-0" />
                  PDF’ten Okunan Uygunsuzluklar ({parsedDeficiencies.filter((d) => d.selected).length}/{parsedDeficiencies.length} seçili)
                </div>
                <span className="text-[11px] text-muted-foreground">
                  Kaydettiğinizde seçili maddeler otomatik bulgu olarak eklenir
                </span>
              </div>
              <div className="space-y-2 max-h-56 overflow-y-auto pr-1">
                {parsedDeficiencies.map((item, idx) => (
                  <div
                    key={`${item.itemNo}-${idx}`}
                    className={`p-2.5 rounded-lg border bg-background space-y-2 transition-opacity ${
                      item.selected ? '' : 'opacity-50'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <label className="flex items-center gap-2 text-xs font-semibold cursor-pointer">
                        <input
                          type="checkbox"
                          checked={item.selected}
                          onChange={(e) =>
                            setParsedDeficiencies((prev) =>
                              prev.map((row, i) => (i === idx ? { ...row, selected: e.target.checked } : row))
                            )
                          }
                          className="rounded border-border"
                        />
                        <span>Madde {item.itemNo}</span>
                      </label>

                      <select
                        value={item.riskScore}
                        onChange={(e) =>
                          setParsedDeficiencies((prev) =>
                            prev.map((row, i) => (i === idx ? { ...row, riskScore: e.target.value } : row))
                          )
                        }
                        className="h-7 px-2 rounded-md border bg-background text-[11px] font-semibold outline-none cursor-pointer"
                      >
                        <option value="Kritik">Kritik</option>
                        <option value="Yüksek">Yüksek</option>
                        <option value="Önemli">Önemli</option>
                        <option value="Olası">Olası</option>
                        <option value="Önemsiz">Önemsiz</option>
                      </select>
                    </div>
                    <textarea
                      rows={2}
                      value={item.finding}
                      onChange={(e) =>
                        setParsedDeficiencies((prev) =>
                          prev.map((row, i) => (i === idx ? { ...row, finding: e.target.value } : row))
                        )
                      }
                      className="w-full p-2 rounded-md border bg-muted/20 text-xs text-foreground outline-none resize-none"
                    />
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Rapor Dosyası Ekleme */}
          <div className="p-3 rounded-xl border border-dashed border-border bg-muted/20 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <div>
                <span className="text-xs font-semibold text-foreground block">
                  Periyodik Kontrol Raporu (Varsa PDF / Görsel)
                </span>
                <span className="text-[11px] text-muted-foreground">
                  Kontrol firmasının düzenlediği raporu buradan ekleyebilirsiniz.
                </span>
              </div>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => fileInputRef.current?.click()}
                disabled={uploadingDoc}
                className="h-8 text-xs gap-1.5 shrink-0"
              >
                {uploadingDoc ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <UploadCloud className="w-3.5 h-3.5 text-primary" />
                )}
                Rapor Yükle
              </Button>
              <input
                ref={fileInputRef}
                type="file"
                multiple
                accept=".pdf,.doc,.docx,.xls,.xlsx,image/*"
                className="hidden"
                onChange={handleReportFileUpload}
              />
            </div>

            {documents.length > 0 && (
              <div className="space-y-1.5 pt-1">
                {documents.map((doc, idx) => (
                  <div
                    key={`${doc.url}-${idx}`}
                    className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg border bg-background text-xs"
                  >
                    <a
                      href={doc.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="flex items-center gap-2 text-primary hover:underline truncate"
                    >
                      <FileText className="w-3.5 h-3.5 shrink-0" />
                      <span className="truncate font-medium">{doc.name}</span>
                    </a>
                    <div className="flex items-center gap-1 shrink-0">
                      {(doc.name?.toLowerCase().endsWith('.pdf') || doc.type?.includes('pdf')) && (
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          disabled={parsingPdf}
                          onClick={() => parsePdfFromUrlAndAutofill(doc.url)}
                          className="h-6 px-2 text-[11px] gap-1 text-primary border-primary/40 hover:bg-primary/10"
                          title="Bu PDF raporundan tarih, sonuç ve uygunsuzlukları oku"
                        >
                          <FileSearch className="w-3 h-3" />
                          {parsingPdf ? 'Okunuyor...' : "PDF'ten Oku"}
                        </Button>
                      )}
                      <button
                        type="button"
                        onClick={() => setDocuments((prev) => prev.filter((_, i) => i !== idx))}
                        className="text-muted-foreground hover:text-destructive p-1"
                        title="Kaldır"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* 4. Satır: Başlangıç ve Bitiş Tarih & Saati */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-3 bg-muted/30 rounded-xl border border-border/70">
            <div>
              <label className="text-xs font-medium text-muted-foreground block mb-1">
                Periyodik Kontrol Başlangıç Tarihi ve Saati
              </label>
              <input
                type="datetime-local"
                value={formData.startDate}
                onChange={(e) => setFormData({ ...formData, startDate: e.target.value })}
                className="w-full h-8 px-2.5 rounded-lg border bg-background text-foreground text-xs outline-none tabular-nums"
              />
            </div>

            <div>
              <label className="text-xs font-medium text-muted-foreground block mb-1">
                Periyodik Kontrol Bitiş Tarihi ve Saati
              </label>
              <input
                type="datetime-local"
                value={formData.endDate}
                onChange={(e) => setFormData({ ...formData, endDate: e.target.value })}
                className="w-full h-8 px-2.5 rounded-lg border bg-background text-foreground text-xs outline-none tabular-nums"
              />
            </div>
          </div>

          {/* Açıklama / Rapor Özeti */}
          <div>
            <label className="text-xs font-semibold text-foreground block mb-1">Rapor Genel Notu / Açıklama</label>
            <textarea
              rows={2}
              placeholder="Rapor veya denetçi açıklamaları..."
              value={formData.notes}
              onChange={(e) => setFormData({ ...formData, notes: e.target.value })}
              className="w-full p-2.5 rounded-xl border bg-background text-foreground text-xs outline-none resize-none"
            />
          </div>

          {/* Alt Butonlar */}
          <div className="flex items-center justify-end gap-3 pt-3 border-t">
            <Button type="button" variant="outline" onClick={onClose} disabled={loading} className="h-9 px-4 text-xs font-medium">
              Vazgeç
            </Button>
            <Button
              type="submit"
              disabled={loading || uploadingDoc}
              className="h-9 px-6 text-xs font-bold bg-primary text-primary-foreground hover:bg-primary/90 shadow-xs"
            >
              {loading ? 'Kaydediliyor...' : 'Kaydet'}
            </Button>
          </div>
        </form>
      </div>
    </div>
  );
};
