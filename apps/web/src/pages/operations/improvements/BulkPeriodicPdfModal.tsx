import React, { useState, useRef, useMemo } from 'react';
import {
  FileStack,
  Upload,
  Loader2,
  CheckCircle2,
  AlertTriangle,
  ChevronDown,
  ChevronRight,
  Building2,
  FileText,
  Sparkles,
  Trash2,
} from 'lucide-react';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import toast from 'react-hot-toast';
import {
  type FacilityOption,
  ELECTRICAL_SHEETS,
  MECHANICAL_SHEETS,
  FIRE_SYSTEMS_SHEETS,
} from './types';

const API = import.meta.env.VITE_API_URL || '';

interface BulkDeficiencyItem {
  id: string;
  selected: boolean;
  finding: string;
  actionPlan: string;
  standardNoteCode?: string;
  assignedTo: string;
  riskScore: 'Kritik' | 'Yüksek' | 'Önemli' | 'Olası' | 'Önemsiz';
}

interface BulkSubReportItem {
  id: string;
  bulkFileId: string;
  sourceFileName?: string;
  selected: boolean;
  expanded: boolean;
  reportNo: string;
  reportTitle: string;
  sectionLocation: string;
  equipmentName: string;
  moduleGroup: 'ELEKTRIK' | 'MEKANIK' | 'YANGIN';
  sheetType: string;
  firmName: string;
  inspectorName: string;
  inspectionDate: string;
  nextInspectionDate: string;
  reportDate: string;
  result: 'Uygun' | 'Uygun Değil';
  pageIndices: number[];
  pageRangeLabel: string;
  subPanelSummary?: {
    totalPanels: number;
    compliantPanels: number;
    nonCompliantPanels: number;
  };
  deficiencies: BulkDeficiencyItem[];
}

interface BulkPeriodicPdfModalProps {
  open: boolean;
  onClose: () => void;
  facilities: FacilityOption[];
  defaultFacilityId?: string;
  onSuccess: () => void;
}

const SHEET_OPTIONS = [
  ...ELECTRICAL_SHEETS.map((s) => ({ ...s, group: 'ELEKTRIK' as const, groupLabel: 'Elektrik Emniyet' })),
  ...MECHANICAL_SHEETS.map((s) => ({ ...s, group: 'MEKANIK' as const, groupLabel: 'Mekanik Emniyet' })),
  ...FIRE_SYSTEMS_SHEETS.map((s) => ({ ...s, group: 'YANGIN' as const, groupLabel: 'Yangın Sistemleri' })),
];

export const BulkPeriodicPdfModal: React.FC<BulkPeriodicPdfModalProps> = ({
  open,
  onClose,
  facilities,
  defaultFacilityId,
  onSuccess,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [facilityId, setFacilityId] = useState<string>(
    defaultFacilityId && defaultFacilityId !== 'ALL' ? defaultFacilityId : ''
  );
  const [parsing, setParsing] = useState(false);
  const [importing, setImporting] = useState(false);
  const [uploadedFileNames, setUploadedFileNames] = useState<string[]>([]);
  const [totalPages, setTotalPages] = useState<number>(0);
  const [detectedFacilityText, setDetectedFacilityText] = useState<string>('');
  const [reports, setReports] = useState<BulkSubReportItem[]>([]);

  const handleReset = () => {
    setUploadedFileNames([]);
    setTotalPages(0);
    setDetectedFacilityText('');
    setReports([]);
  };

  const tryAutoMatchFacility = (facText: string) => {
    if (facilityId || !facText) return;
    const norm = (s: string) =>
      s
        .toLocaleLowerCase('tr-TR')
        .replace(/ı/g, 'i')
        .replace(/ğ/g, 'g')
        .replace(/ü/g, 'u')
        .replace(/ş/g, 's')
        .replace(/ö/g, 'o')
        .replace(/ç/g, 'c');
    const target = norm(facText);
    const matched = facilities.find((f) => {
      const n1 = norm(f.shortName || '');
      const n2 = norm(f.name || '');
      return (n1 && target.includes(n1)) || (n2 && target.includes(n2));
    });
    if (matched) {
      setFacilityId(matched.id);
    }
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    e.target.value = '';
    if (files.length === 0) return;

    const invalid = files.find((f) => !f.name.toLowerCase().endsWith('.pdf'));
    if (invalid) {
      toast.error(`Lütfen yalnızca PDF dosyası seçin (${invalid.name}).`);
      return;
    }

    try {
      setParsing(true);
      handleReset();
      setUploadedFileNames(files.map((f) => f.name));

      const formData = new FormData();
      files.forEach((f) => formData.append('files', f));

      const token = localStorage.getItem('token');
      const res = await fetch(`${API}/api/operations/improvements/periodic-reports/bulk-parse-pdf`, {
        method: 'POST',
        headers: {
          Authorization: token ? `Bearer ${token}` : '',
        },
        body: formData,
      });

      const json = await res.json();
      if (!json.success) {
        throw new Error(json.message || 'PDF ayrıştırılamadı.');
      }

      const data = json.data;
      setTotalPages(data.totalPages || 0);
      setDetectedFacilityText(data.facilityText || '');
      tryAutoMatchFacility(data.facilityText || '');

      const mapped: BulkSubReportItem[] = (data.reports || []).map((r: any, idx: number) => ({
        id: r.id || `rep-${idx}`,
        bulkFileId: r.bulkFileId || '',
        sourceFileName: r.sourceFileName || '',
        selected: true,
        expanded: (r.deficiencies || []).length > 0,
        reportNo: r.reportNo || '',
        reportTitle: r.reportTitle || 'Diğer Ekipman',
        sectionLocation: r.sectionLocation || '',
        equipmentName: r.equipmentName || r.reportTitle || '',
        moduleGroup:
          r.moduleGroup === 'ELEKTRIK'
            ? 'ELEKTRIK'
            : r.moduleGroup === 'YANGIN'
            ? 'YANGIN'
            : 'MEKANIK',
        sheetType: r.sheetType || 'DIGER_MEKANIK_EKIPMANLAR',
        firmName: r.firmName || 'Teknik Denetim',
        inspectorName: r.inspectorName || '',
        inspectionDate: r.inspectionDate || '',
        nextInspectionDate: r.nextInspectionDate || '',
        reportDate: r.reportDate || '',
        result: r.result === 'Uygun Değil' ? 'Uygun Değil' : 'Uygun',
        pageIndices: Array.isArray(r.pageIndices) ? r.pageIndices : [],
        pageRangeLabel: r.pageRangeLabel || '',
        subPanelSummary: r.subPanelSummary,
        deficiencies: (r.deficiencies || []).map((d: any, dIdx: number) => ({
          id: `def-${idx}-${dIdx}`,
          selected: true,
          finding: d.finding || '',
          actionPlan: d.actionPlan || '',
          standardNoteCode: d.standardNoteCode || undefined,
          assignedTo: d.assignedTo || 'Teknik Hizmetler Müdürlüğü',
          riskScore: d.riskScore || 'Yüksek',
        })),
      }));

      setReports(mapped);
      if (mapped.length === 0) {
        toast.error('PDF içerisinde ayrıştırılabilir periyodik kontrol raporu bulunamadı.');
      } else {
        toast.success(`${files.length} PDF içinden ${mapped.length} adet PK raporu ayrıştırıldı.`);
      }
    } catch (err: any) {
      console.error('Bulk parse error:', err);
      toast.error(err.message || 'Toplu PDF okuma hatası.');
      handleReset();
    } finally {
      setParsing(false);
    }
  };

  const selectedSummary = useMemo(() => {
    const selectedReports = reports.filter((r) => r.selected);
    const totalDefs = selectedReports.reduce(
      (sum, r) => sum + r.deficiencies.filter((d) => d.selected && d.finding.trim()).length,
      0
    );
    return {
      reportCount: selectedReports.length,
      deficiencyCount: totalDefs,
    };
  }, [reports]);

  const allSelected = reports.length > 0 && reports.every((r) => r.selected);

  const toggleAllReports = () => {
    const nextVal = !allSelected;
    setReports((prev) => prev.map((r) => ({ ...r, selected: nextVal })));
  };

  const updateReport = (id: string, patch: Partial<BulkSubReportItem>) => {
    setReports((prev) => prev.map((r) => (r.id === id ? { ...r, ...patch } : r)));
  };

  const updateDeficiency = (reportId: string, defId: string, patch: Partial<BulkDeficiencyItem>) => {
    setReports((prev) =>
      prev.map((r) =>
        r.id === reportId
          ? {
              ...r,
              deficiencies: r.deficiencies.map((d) => (d.id === defId ? { ...d, ...patch } : d)),
            }
          : r
      )
    );
  };

  const handleImport = async () => {
    if (!facilityId) {
      toast.error('Lütfen raporların aktarılacağı Hastane / Tesisi seçin.');
      return;
    }
    const selected = reports.filter((r) => r.selected);
    if (selected.length === 0) {
      toast.error('Lütfen en az bir rapor seçin.');
      return;
    }

    try {
      setImporting(true);
      const token = localStorage.getItem('token');
      const payload = {
        facilityId,
        items: selected.map((r) => ({
          bulkFileId: r.bulkFileId,
          reportNo: r.reportNo,
          reportTitle: r.reportTitle,
          equipmentName: r.equipmentName,
          moduleGroup: r.moduleGroup,
          sheetType: r.sheetType,
          firmName: r.firmName,
          inspectorName: r.inspectorName,
          inspectionDate: r.inspectionDate,
          nextInspectionDate: r.nextInspectionDate,
          reportDate: r.reportDate,
          result: r.result,
          pageIndices: r.pageIndices,
          deficiencies: r.deficiencies
            .filter((d) => d.selected && d.finding.trim().length > 0)
            .map((d) => ({
              finding: d.finding.trim(),
              actionPlan: d.actionPlan?.trim() || undefined,
              standardNoteCode: d.standardNoteCode,
              assignedTo: d.assignedTo || 'Teknik Hizmetler Müdürlüğü',
              riskScore: d.riskScore || 'Yüksek',
            })),
        })),
      };

      const res = await fetch(`${API}/api/operations/improvements/periodic-reports/bulk-import`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: token ? `Bearer ${token}` : '',
        },
        body: JSON.stringify(payload),
      });

      const json = await res.json();
      if (!json.success) {
        throw new Error(json.message || 'Aktarım başarısız oldu.');
      }

      toast.success(json.message || 'Toplu PK aktarımı tamamlandı.');
      handleReset();
      onSuccess();
      onClose();
    } catch (err: any) {
      console.error('Bulk import error:', err);
      toast.error(err.message || 'Aktarım sırasında hata oluştu.');
    } finally {
      setImporting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(v) => { if (!v && !parsing && !importing) onClose(); }}>
      <DialogContent className="max-w-5xl max-h-[90vh] flex flex-col p-0 overflow-hidden">
        <DialogHeader className="px-6 pt-5 pb-4 border-b border-border/70 shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-primary/10 text-primary flex items-center justify-center shrink-0">
              <FileStack className="w-5 h-5" />
            </div>
            <div>
              <DialogTitle className="text-lg font-bold">
                Toplu Periyodik Kontrol (PK) PDF İçe Aktar
              </DialogTitle>
              <DialogDescription className="text-xs mt-0.5">
                Bir veya birden fazla Teknik Denetim PDF dosyasını seçin; Elektrik, Mekanik ve Yangın raporları bölünür, uygunsuzluklar Teknik Hizmetler Müdürlüğü sorumluluğunda ve Yüksek riskle hazırlanır.
              </DialogDescription>
            </div>
          </div>
        </DialogHeader>

        {/* Üst Kontrol Çubuğu: Tesis Seçimi ve Çoklu PDF Yükleme */}
        <div className="px-6 py-4 bg-muted/30 border-b border-border/60 flex flex-col sm:flex-row sm:items-center gap-3 shrink-0">
          <div className="flex-1 min-w-[220px]">
            <label className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5 mb-1">
              <Building2 className="w-3.5 h-3.5" />
              Hastane / Tesis Seçimi *
            </label>
            <select
              value={facilityId}
              onChange={(e) => setFacilityId(e.target.value)}
              disabled={importing}
              className="w-full h-9 rounded-lg border border-border bg-background px-3 text-xs font-semibold outline-none focus:ring-2 focus:ring-primary/30"
            >
              <option value="">Tesis seçiniz...</option>
              {facilities.map((fac) => (
                <option key={fac.id} value={fac.id}>
                  {fac.shortName || fac.name}
                </option>
              ))}
            </select>
            {detectedFacilityText && (
              <p className="text-[11px] text-muted-foreground mt-1 truncate">
                PDF&apos;te algılanan tesis: <span className="font-medium text-foreground">{detectedFacilityText}</span>
              </p>
            )}
          </div>

          <div className="flex items-end gap-2">
            <input
              ref={fileInputRef}
              type="file"
              multiple
              accept="application/pdf,.pdf"
              onChange={handleFileChange}
              className="hidden"
            />
            <Button
              type="button"
              variant={reports.length > 0 ? 'outline' : 'default'}
              size="sm"
              disabled={parsing || importing}
              onClick={() => fileInputRef.current?.click()}
              className="h-9 text-xs font-bold gap-2"
            >
              {parsing ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  Ayrıştırılıyor...
                </>
              ) : (
                <>
                  <Upload className="w-4 h-4" />
                  {reports.length > 0 ? 'Farklı PDF Paketleri Seç' : 'PDF Dosyalarını Seç (Çoklu)'}
                </>
              )}
            </Button>
          </div>
        </div>

        {/* İçerik Alanı */}
        <div className="flex-1 overflow-y-auto px-6 py-4 space-y-3">
          {parsing && (
            <div className="py-16 flex flex-col items-center justify-center text-center gap-3">
              <Loader2 className="w-8 h-8 animate-spin text-primary" />
              <div className="text-sm font-semibold">PDF sayfaları taranıyor ve raporlara bölünüyor...</div>
              <div className="text-xs text-muted-foreground">
                Büyük dosyalarda (örn. 500+ sayfa Topraklama + İç Tesisat) bu işlem 10-25 saniye sürebilir.
              </div>
            </div>
          )}

          {!parsing && reports.length === 0 && (
            <div className="py-14 border-2 border-dashed border-border/80 rounded-2xl flex flex-col items-center justify-center text-center px-6">
              <Sparkles className="w-9 h-9 text-primary/70 mb-3" />
              <div className="text-sm font-semibold text-foreground">
                Tesise Ait PK PDF Dosyalarını Tek Seferde Seçin
              </div>
              <p className="text-xs text-muted-foreground max-w-xl mt-1.5 leading-relaxed">
                Örn: <strong>RAPORLAR 1, 2, 3, 4.pdf</strong> dosyalarının tamamını aynı anda seçebilirsiniz. Sistem <strong>Topraklama</strong> notlarını ve konumlarını, <strong>Elektrik İç Tesisatı</strong> panolarını, <strong>Mekanik</strong> ve <strong>Yangın</strong> raporlarını otomatik ayırıp önizlemeye getirir.
              </p>
            </div>
          )}

          {!parsing && reports.length > 0 && (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2 pb-1">
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <Badge variant="secondary" className="font-semibold">
                    <FileText className="w-3 h-3 mr-1" />
                    {uploadedFileNames.length} PDF ({totalPages} sayfa)
                  </Badge>
                  <span className="text-muted-foreground">
                    • <strong>{reports.length}</strong> PK raporu tespit edildi
                  </span>
                </div>
                <button
                  type="button"
                  onClick={toggleAllReports}
                  className="text-xs font-semibold text-primary hover:underline cursor-pointer"
                >
                  {allSelected ? 'Tüm Seçimleri Kaldır' : 'Tümünü Seç'}
                </button>
              </div>

              <div className="space-y-2.5">
                {reports.map((rep) => {
                  const selectedDefCount = rep.deficiencies.filter((d) => d.selected && d.finding.trim()).length;
                  return (
                    <div
                      key={rep.id}
                      className={`border rounded-xl transition-colors ${
                        rep.selected ? 'border-border bg-card' : 'border-border/50 bg-muted/20 opacity-60'
                      }`}
                    >
                      {/* Rapor Başlık Satırı */}
                      <div className="p-3 flex flex-wrap items-center gap-2.5">
                        <input
                          type="checkbox"
                          checked={rep.selected}
                          onChange={(e) => updateReport(rep.id, { selected: e.target.checked })}
                          className="w-4 h-4 accent-primary cursor-pointer shrink-0"
                        />

                        <button
                          type="button"
                          onClick={() => updateReport(rep.id, { expanded: !rep.expanded })}
                          className="p-1 rounded hover:bg-muted text-muted-foreground cursor-pointer shrink-0"
                          title="Uygunsuzlukları Göster / Gizle"
                        >
                          {rep.expanded ? <ChevronDown className="w-4 h-4" /> : <ChevronRight className="w-4 h-4" />}
                        </button>

                        {/* Rapor No & Sayfa */}
                        <div className="min-w-[125px]">
                          <div className="text-xs font-bold font-mono text-foreground truncate max-w-[140px]" title={rep.reportNo}>
                            {rep.reportNo || 'No Yok'}
                          </div>
                          <div className="text-[10px] text-muted-foreground">
                            Sayfa {rep.pageRangeLabel} ({rep.pageIndices.length} sf)
                          </div>
                          {rep.subPanelSummary && (
                            <div className="text-[10px] font-semibold text-blue-600 dark:text-blue-400">
                              {rep.subPanelSummary.totalPanels} pano ({rep.subPanelSummary.nonCompliantPanels} uygunsuz)
                            </div>
                          )}
                        </div>

                        {/* Ekipman Adı (Düzenlenebilir) */}
                        <div className="flex-1 min-w-[180px]">
                          <div className="text-[10px] font-semibold text-muted-foreground mb-0.5 truncate">
                            Ekipman / Bölüm Adı ({rep.reportTitle})
                          </div>
                          <input
                            type="text"
                            value={rep.equipmentName}
                            onChange={(e) => updateReport(rep.id, { equipmentName: e.target.value })}
                            className="w-full h-7 px-2 rounded border border-border/80 bg-background text-xs font-medium outline-none focus:ring-1 focus:ring-primary"
                          />
                        </div>

                        {/* Hedef Sekme */}
                        <div className="min-w-[205px]">
                          <div className="text-[10px] font-semibold text-muted-foreground mb-0.5">
                            Hedef Sekme
                          </div>
                          <select
                            value={rep.sheetType}
                            onChange={(e) => {
                              const opt = SHEET_OPTIONS.find((s) => s.key === e.target.value);
                              updateReport(rep.id, {
                                sheetType: e.target.value,
                                moduleGroup: opt?.group || 'MEKANIK',
                              });
                            }}
                            className="w-full h-7 px-2 rounded border border-border/80 bg-background text-xs font-semibold outline-none focus:ring-1 focus:ring-primary"
                          >
                            <optgroup label="Elektrik Emniyet">
                              {ELECTRICAL_SHEETS.map((s) => (
                                <option key={s.key} value={s.key}>
                                  {s.name}
                                </option>
                              ))}
                            </optgroup>
                            <optgroup label="Mekanik Emniyet">
                              {MECHANICAL_SHEETS.map((s) => (
                                <option key={s.key} value={s.key}>
                                  {s.name}
                                </option>
                              ))}
                            </optgroup>
                            <optgroup label="Yangın Sistemleri">
                              {FIRE_SYSTEMS_SHEETS.map((s) => (
                                <option key={s.key} value={s.key}>
                                  {s.name}
                                </option>
                              ))}
                            </optgroup>
                          </select>
                        </div>

                        {/* Sonuç */}
                        <div className="min-w-[110px]">
                          <div className="text-[10px] font-semibold text-muted-foreground mb-0.5">
                            Sonuç
                          </div>
                          <button
                            type="button"
                            onClick={() =>
                              updateReport(rep.id, {
                                result: rep.result === 'Uygun' ? 'Uygun Değil' : 'Uygun',
                              })
                            }
                            className={`h-7 px-2.5 rounded text-xs font-bold flex items-center gap-1 cursor-pointer border ${
                              rep.result === 'Uygun'
                                ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border-emerald-500/30'
                                : 'bg-red-500/10 text-red-700 dark:text-red-300 border-red-500/30'
                            }`}
                          >
                            {rep.result === 'Uygun' ? (
                              <CheckCircle2 className="w-3.5 h-3.5" />
                            ) : (
                              <AlertTriangle className="w-3.5 h-3.5" />
                            )}
                            {rep.result}
                          </button>
                        </div>

                        {/* Tarih */}
                        <div className="min-w-[115px]">
                          <div className="text-[10px] font-semibold text-muted-foreground mb-0.5">
                            Kontrol Tarihi
                          </div>
                          <input
                            type="date"
                            value={rep.inspectionDate}
                            onChange={(e) => updateReport(rep.id, { inspectionDate: e.target.value })}
                            className="h-7 px-1.5 rounded border border-border/80 bg-background text-[11px] outline-none"
                          />
                        </div>

                        {/* Uygunsuzluk Sayacı */}
                        {rep.deficiencies.length > 0 && (
                          <Badge
                            variant="outline"
                            className="text-[11px] border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300 cursor-pointer"
                            onClick={() => updateReport(rep.id, { expanded: !rep.expanded })}
                          >
                            {selectedDefCount}/{rep.deficiencies.length} Bulgu
                          </Badge>
                        )}
                      </div>

                      {/* Açılır Uygunsuzluklar Listesi */}
                      {rep.expanded && (
                        <div className="px-4 pb-3 pt-2 border-t border-border/60 bg-muted/20 space-y-2.5">
                          {rep.deficiencies.length === 0 ? (
                            <div className="text-xs text-muted-foreground italic">
                              Bu raporda otomatik tespit edilen uygunsuzluk maddesi bulunmuyor.
                            </div>
                          ) : (
                            rep.deficiencies.map((def, dIdx) => (
                              <div key={def.id} className="p-2.5 rounded-lg border border-border/60 bg-background/70 space-y-2">
                                <div className="flex items-start gap-2">
                                  <input
                                    type="checkbox"
                                    checked={def.selected}
                                    onChange={(e) =>
                                      updateDeficiency(rep.id, def.id, { selected: e.target.checked })
                                    }
                                    className="w-3.5 h-3.5 mt-1.5 accent-primary cursor-pointer shrink-0"
                                  />
                                  <span className="text-[11px] font-bold text-muted-foreground mt-1 w-5 shrink-0">
                                    {dIdx + 1}.
                                  </span>
                                  <div className="flex-1 space-y-1.5">
                                    <textarea
                                      rows={2}
                                      value={def.finding}
                                      onChange={(e) =>
                                        updateDeficiency(rep.id, def.id, { finding: e.target.value })
                                      }
                                      placeholder="Bulgu metni..."
                                      className="w-full text-xs p-2 rounded-lg border border-border/80 bg-background outline-none focus:ring-1 focus:ring-primary resize-y"
                                    />
                                    <textarea
                                      rows={2}
                                      value={def.actionPlan}
                                      onChange={(e) =>
                                        updateDeficiency(rep.id, def.id, { actionPlan: e.target.value })
                                      }
                                      placeholder="Planlanan Faaliyet (İş Planı) / Tespit Edilen Konumlar..."
                                      className="w-full text-[11px] p-2 rounded-lg border border-border/70 bg-muted/20 outline-none focus:ring-1 focus:ring-primary resize-y"
                                    />
                                  </div>
                                  <div className="flex flex-col gap-1.5 shrink-0 w-36">
                                    <select
                                      value={def.riskScore}
                                      onChange={(e) =>
                                        updateDeficiency(rep.id, def.id, {
                                          riskScore: e.target.value as BulkDeficiencyItem['riskScore'],
                                        })
                                      }
                                      className="h-7 px-2 rounded-lg border border-border/80 bg-background text-xs font-semibold outline-none"
                                    >
                                      <option value="Kritik">Kritik</option>
                                      <option value="Yüksek">Yüksek</option>
                                      <option value="Önemli">Önemli</option>
                                      <option value="Olası">Olası</option>
                                      <option value="Önemsiz">Önemsiz</option>
                                    </select>
                                    <input
                                      type="text"
                                      value={def.assignedTo}
                                      onChange={(e) =>
                                        updateDeficiency(rep.id, def.id, { assignedTo: e.target.value })
                                      }
                                      placeholder="Sorumlu Departman"
                                      className="h-7 px-2 rounded-lg border border-border/80 bg-background text-[11px] outline-none"
                                    />
                                  </div>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      updateReport(rep.id, {
                                        deficiencies: rep.deficiencies.filter((x) => x.id !== def.id),
                                      })
                                    }
                                    className="p-1.5 text-muted-foreground hover:text-red-500 cursor-pointer shrink-0"
                                    title="Maddeyi Kaldır"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                </div>
                              </div>
                            ))
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </>
          )}
        </div>

        <DialogFooter className="px-6 py-3.5 border-t border-border/70 bg-muted/20 flex items-center justify-between gap-3 shrink-0">
          <div className="text-xs text-muted-foreground">
            {reports.length > 0 && (
              <>
                Aktarılacak: <strong>{selectedSummary.reportCount}</strong> PK raporu,{' '}
                <strong>{selectedSummary.deficiencyCount}</strong> uygunsuzluk bulgusu (Sorumlu: <strong>Teknik Hizmetler Müdürlüğü</strong>)
              </>
            )}
          </div>
          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={parsing || importing}
              onClick={onClose}
            >
              İptal
            </Button>
            <Button
              type="button"
              size="sm"
              disabled={parsing || importing || !facilityId || selectedSummary.reportCount === 0}
              onClick={handleImport}
              className="font-bold gap-1.5"
            >
              {importing ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  Bölünüyor ve Aktarılıyor...
                </>
              ) : (
                <>
                  <CheckCircle2 className="w-4 h-4" />
                  Onayla ve Sisteme Aktar ({selectedSummary.reportCount})
                </>
              )}
            </Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};
