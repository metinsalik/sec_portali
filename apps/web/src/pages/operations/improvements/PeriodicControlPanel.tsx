import React, { useState, useEffect, useMemo } from 'react';
import { 
  ShieldCheck, ChevronDown, ChevronUp, Plus, History, AlertTriangle, 
  CheckCircle2, Clock, Calendar, RefreshCw, FileText, Edit2, FileStack
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from '@/components/ui/dialog';
import toast from 'react-hot-toast';
import {
  type FacilityOption,
  type PeriodicControlSummaryItem,
  type ImprovementPeriodicReport,
  extractPeriodicEquipment,
} from './types';
import { PeriodicReportModal } from './PeriodicReportModal';
import { PeriodicReportHistoryModal } from './PeriodicReportHistoryModal';
import { BulkPeriodicPdfModal } from './BulkPeriodicPdfModal';
import { useAuth } from '@/context/AuthContext';

const ALLOWED_BULK_PDF_USERS = new Set([
  'metin.salik',
  'murat.bakal',
  'fatmagamze.nargozonder',
]);

const API = import.meta.env.VITE_API_URL || '';

interface PeriodicControlPanelProps {
  sheetType: string;
  sheetTitle: string;
  facilities: FacilityOption[];
  selectedFacilityId: string;
  onFacilityChange?: (facilityId: string) => void;
  onOpenAddFinding: (facilityId?: string, reportId?: string, equipmentName?: string) => void;
  refreshTrigger?: number;
}

export const PeriodicControlPanel: React.FC<PeriodicControlPanelProps> = ({
  sheetType,
  sheetTitle,
  facilities,
  selectedFacilityId,
  onFacilityChange,
  onOpenAddFinding,
  refreshTrigger,
}) => {
  // Akordiyon varsayılan olarak kapalı gelsin
  const [isOpen, setIsOpen] = useState(false);
  const [items, setItems] = useState<PeriodicControlSummaryItem[]>([]);
  const [loading, setLoading] = useState(true);

  // Modallar
  const [showAddReportModal, setShowAddReportModal] = useState(false);
  const [showBulkImportModal, setShowBulkImportModal] = useState(false);
  const { user } = useAuth();
  const canBulkImportPdf = ALLOWED_BULK_PDF_USERS.has(
    String(user?.username || '').trim().toLowerCase().split('@')[0]
  );
  const [addModalFacilityId, setAddModalFacilityId] = useState<string | undefined>(undefined);
  const [reportToEdit, setReportToEdit] = useState<ImprovementPeriodicReport | null>(null);
  const [historyFacility, setHistoryFacility] = useState<{ id: string; name: string } | null>(null);
  const [nonConformityPrompt, setNonConformityPrompt] = useState<{
    facilityId: string;
    reportId: string;
    equipmentName?: string;
  } | null>(null);

  const fetchSummary = async () => {
    try {
      setLoading(true);
      const token = localStorage.getItem('token');
      const url = `${API}/api/operations/improvements/periodic-reports?sheetType=${sheetType}&facilityId=${selectedFacilityId}`;
      const res = await fetch(url, {
        headers: { 'Authorization': token ? `Bearer ${token}` : '' }
      });
      const d = await res.json();
      if (d.success && Array.isArray(d.data)) {
        setItems(d.data);
      }
    } catch (err) {
      console.error('Error fetching periodic reports summary:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchSummary();
  }, [sheetType, selectedFacilityId, refreshTrigger]);

  // 0 olan hastaneleri gösterme: Yalnızca raporu olan veya açık bulgusu olan hastaneleri filtrele
  const visibleItems = useMemo(() => {
    return items.filter(item => {
      if (selectedFacilityId !== 'ALL') return true;
      return item.report !== null || item.openCount > 0;
    });
  }, [items, selectedFacilityId]);

  // Akordeon başlığında doğrudan gösterilecek özet etiketleri (Badges) ve KPI metrikleri
  const stats = useMemo(() => {
    let uygun = 0;
    let uygunDegil = 0;
    let totalOpen = 0;
    let totalCritical = 0;
    let overdue = 0;
    let expiringSoon = 0;

    visibleItems.forEach(item => {
      if (item.report?.result === 'Uygun') uygun++;
      if (item.report?.result === 'Uygun Değil') uygunDegil++;
      totalOpen += item.openCount;
      totalCritical += item.openCriticalCount;
      if (item.isOverdue) {
        overdue++;
      } else if (item.daysRemaining !== null && item.daysRemaining >= 0 && item.daysRemaining <= 30) {
        expiringSoon++;
      }
    });

    return {
      totalTracked: visibleItems.filter(i => i.report !== null).length,
      uygun,
      uygunDegil,
      totalOpen,
      totalCritical,
      overdue,
      expiringSoon,
    };
  }, [visibleItems]);

  return (
    <div className="bg-card text-card-foreground border rounded-2xl shadow-xs overflow-hidden transition-all font-sans">
      
      {/* ─────────────────────────────────────────────────────────────────── */}
      {/* BAŞLIK & FİLTRE VE YENİ RAPOR EKLE BARI (Görsel 3 Üst Kısmı)          */}
      {/* ─────────────────────────────────────────────────────────────────── */}
      <div className="px-5 py-3.5 bg-muted/30 border-b flex flex-wrap items-center justify-between gap-3">
        
        {/* Sol: Akordeon Başlığı & Üzerindeki Doğrudan Etiketler */}
        <div className="flex items-center gap-3 flex-wrap">
          <button
            type="button"
            onClick={() => setIsOpen(!isOpen)}
            className="flex items-center gap-2 font-bold text-sm text-foreground hover:text-primary transition-colors cursor-pointer select-none"
          >
            <div className="w-8 h-8 rounded-lg bg-primary/10 text-primary flex items-center justify-center shrink-0">
              <ShieldCheck className="w-4 h-4" />
            </div>
            <span>Periyodik Kontrol Bilgileri</span>
            {isOpen ? (
              <ChevronUp className="w-4 h-4 text-muted-foreground" />
            ) : (
              <ChevronDown className="w-4 h-4 text-muted-foreground" />
            )}
          </button>

          {/* Akordeon Üzerine Doğrudan Gelen Etiketler (Badges) */}
          <div className="flex items-center gap-1.5 flex-wrap">
            {stats.uygun > 0 && (
              <Badge className="bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 border border-emerald-300 dark:border-emerald-800 text-[11px] font-bold px-2.5 py-0.5 shadow-2xs flex items-center gap-1">
                <CheckCircle2 className="w-3 h-3 text-emerald-600" />
                {stats.uygun} Uygun
              </Badge>
            )}

            {stats.uygunDegil > 0 && (
              <Badge className="bg-red-500/15 text-red-700 dark:text-red-400 border border-red-300 dark:border-red-800 text-[11px] font-bold px-2.5 py-0.5 shadow-2xs flex items-center gap-1">
                <AlertTriangle className="w-3 h-3 text-red-600" />
                {stats.uygunDegil} Uygun Değil
              </Badge>
            )}

            {stats.totalOpen > 0 && (
              <Badge variant="outline" className="text-[11px] font-semibold text-foreground px-2.5 py-0.5 shadow-2xs bg-background">
                {stats.totalOpen} Açık Bulgu
              </Badge>
            )}

            {stats.totalCritical > 0 && (
              <Badge className="bg-red-600 text-white text-[11px] font-bold px-2.5 py-0.5 shadow-2xs">
                {stats.totalCritical} Kritik
              </Badge>
            )}

            {stats.overdue > 0 && (
              <Badge className="bg-rose-500/20 text-rose-700 dark:text-rose-400 border border-rose-300 text-[11px] font-bold px-2.5 py-0.5 shadow-2xs animate-pulse">
                {stats.overdue} Süresi Geçen
              </Badge>
            )}

            {visibleItems.length === 0 && !loading && (
              <Badge variant="outline" className="text-[11px] text-muted-foreground bg-background">
                Aktif Takip Yok
              </Badge>
            )}
          </div>
        </div>

        {/* Sağ: Hastane Filtresi & Yeni İşlem/Rapor Ekle Butonu */}
        <div className="flex items-center gap-2 flex-wrap">
          {/* Hastane Filtresi */}
          {onFacilityChange && (
            <div className="flex items-center gap-1.5 bg-background border rounded-lg px-2.5 py-1 text-xs shadow-2xs">
              <span className="text-muted-foreground text-[11px] font-medium hidden sm:inline">Hastane:</span>
              <select
                value={selectedFacilityId}
                onChange={(e) => onFacilityChange(e.target.value)}
                className="bg-transparent text-xs font-semibold text-foreground outline-none cursor-pointer pr-1"
              >
                <option value="ALL">Tüm Hastaneler</option>
                {facilities.map(fac => (
                  <option key={fac.id} value={fac.id}>
                    {fac.shortName || fac.name}
                  </option>
                ))}
              </select>
            </div>
          )}

          {/* Yenile */}
          <Button
            variant="outline"
            size="sm"
            onClick={fetchSummary}
            className="h-8 w-8 p-0"
            title="Yenile"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          </Button>

          {/* Toplu PK PDF İçe Aktar (Elektrik, Mekanik & Yangın — Yetkili 3 Kullanıcı) */}
          {canBulkImportPdf && [
            'ELEKTRIK_PK', 'TOPRAKLAMA_PK', 'PARATONER_PK', 'JENERATOR_PK', 'ELEKTRIK_PANO_KONTROLLERI', 'TRAFO', 'UPS',
            'KAZANLAR', 'CHILLERLER', 'KLIMA_SANTRALLERI', 'DIGER_MEKANIK_EKIPMANLAR',
            'SULU_SONDURME_PK_BAKIM', 'GAZLI_SONDURME_PK_BAKIM', 'BASINCLANDIRMA_PK_BAKIM', 'YANGIN_ALGILAMA_PK_BAKIM',
          ].includes(sheetType) && (
            <Button
              variant="outline"
              size="sm"
              onClick={() => setShowBulkImportModal(true)}
              className="h-8 text-xs font-bold border-primary/40 text-primary hover:bg-primary/5"
            >
              <FileStack className="w-3.5 h-3.5 mr-1" />
              Toplu PDF İçe Aktar
            </Button>
          )}

          {/* Yeni İşlem / Rapor Ekle Butonu */}
          <Button
            size="sm"
            onClick={() => {
              setReportToEdit(null);
              setAddModalFacilityId(selectedFacilityId !== 'ALL' ? selectedFacilityId : undefined);
              setShowAddReportModal(true);
            }}
            className="h-8 text-xs font-bold bg-primary text-primary-foreground hover:bg-primary/90 shadow-2xs"
          >
            <Plus className="w-3.5 h-3.5 mr-1" />
            İşlem / Rapor Ekle
          </Button>
        </div>

      </div>

      {/* ─────────────────────────────────────────────────────────────────── */}
      {/* UYGUN DEĞİL UYARI BANNERI (En Kısa Sürede Giderilip Yenilenmeli)    */}
      {/* ─────────────────────────────────────────────────────────────────── */}
      {(() => {
        const nonCompliantItems = visibleItems.filter((item) => item.report?.result === 'Uygun Değil');
        if (nonCompliantItems.length === 0) return null;
        const facNames = Array.from(
          new Set(nonCompliantItems.map((i) => i.facility.shortName || i.facility.name))
        );
        return (
          <div className="px-5 py-3 bg-red-500/10 border-b border-red-500/30 flex items-start gap-2.5 text-xs text-red-900 dark:text-red-200">
            <AlertTriangle className="w-4 h-4 text-red-600 dark:text-red-400 shrink-0 mt-0.5" />
            <div className="leading-relaxed">
              <strong className="font-bold">Uygunsuzluk Uyarısı:</strong>{' '}
              {facNames.length === 1 ? (
                <>
                  <strong>{facNames[0]}</strong> için en kısa sürede eksiklikler giderilerek Periyodik Kontrol yenilenmelidir.
                </>
              ) : (
                <>
                  <strong>{facNames.join(', ')}</strong> ({facNames.length} tesis) için en kısa sürede eksiklikler giderilerek Periyodik Kontrol yenilenmelidir.
                </>
              )}
            </div>
          </div>
        );
      })()}

      {/* ─────────────────────────────────────────────────────────────────── */}
      {/* KPI ÖZET ŞERİDİ (Bulguların Başında Her Zaman Görünür)              */}
      {/* ─────────────────────────────────────────────────────────────────── */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 p-4 bg-background border-b border-border/60">
        <div className="rounded-xl border border-emerald-500/25 bg-emerald-500/5 p-3 flex items-center justify-between gap-3">
          <div>
            <div className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-400 uppercase tracking-wide">
              Uygun Kontrol
            </div>
            <div className="text-2xl font-bold tabular-nums text-foreground mt-0.5">
              {stats.uygun}
            </div>
            <div className="text-[11px] text-muted-foreground">
              1 yıllık geçerlilik aktif
            </div>
          </div>
          <div className="w-9 h-9 rounded-lg bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0">
            <CheckCircle2 className="w-5 h-5" />
          </div>
        </div>

        <div className="rounded-xl border border-red-500/25 bg-red-500/5 p-3 flex items-center justify-between gap-3">
          <div>
            <div className="text-[11px] font-semibold text-red-700 dark:text-red-400 uppercase tracking-wide">
              Uygun Değil
            </div>
            <div className="text-2xl font-bold tabular-nums text-foreground mt-0.5">
              {stats.uygunDegil}
            </div>
            <div className="text-[11px] text-muted-foreground">
              Madde takibi gereken rapor
            </div>
          </div>
          <div className="w-9 h-9 rounded-lg bg-red-500/15 text-red-600 dark:text-red-400 flex items-center justify-center shrink-0">
            <AlertTriangle className="w-5 h-5" />
          </div>
        </div>

        <div className="rounded-xl border border-amber-500/25 bg-amber-500/5 p-3 flex items-center justify-between gap-3">
          <div>
            <div className="text-[11px] font-semibold text-amber-700 dark:text-amber-400 uppercase tracking-wide">
              Süresi Geçen / Yaklaşan
            </div>
            <div className="text-2xl font-bold tabular-nums text-foreground mt-0.5 flex items-baseline gap-1.5">
              <span>{stats.overdue}</span>
              {stats.expiringSoon > 0 && (
                <span className="text-xs font-semibold text-amber-600 dark:text-amber-400">
                  (+{stats.expiringSoon} 30g)
                </span>
              )}
            </div>
            <div className="text-[11px] text-muted-foreground">
              Yenileme bekleyen kontrol
            </div>
          </div>
          <div className="w-9 h-9 rounded-lg bg-amber-500/15 text-amber-600 dark:text-amber-400 flex items-center justify-center shrink-0">
            <Clock className="w-5 h-5" />
          </div>
        </div>

        <div className="rounded-xl border border-border bg-muted/30 p-3 flex items-center justify-between gap-3">
          <div>
            <div className="text-[11px] font-semibold text-muted-foreground uppercase tracking-wide">
              Açık Bulgu / Kritik
            </div>
            <div className="text-2xl font-bold tabular-nums text-foreground mt-0.5 flex items-baseline gap-2">
              <span>{stats.totalOpen}</span>
              {stats.totalCritical > 0 && (
                <span className="text-xs font-bold text-red-600 dark:text-red-400">
                  ({stats.totalCritical} kritik)
                </span>
              )}
            </div>
            <div className="text-[11px] text-muted-foreground">
              Toplam {stats.totalTracked} kayıtlı rapor
            </div>
          </div>
          <div className="w-9 h-9 rounded-lg bg-primary/10 text-primary flex items-center justify-center shrink-0">
            <ShieldCheck className="w-5 h-5" />
          </div>
        </div>
      </div>

      {/* ─────────────────────────────────────────────────────────────────── */}
      {/* AKORDEON İÇERİĞİ: HASTANE BAZLI PK BİLGİLERİ LİSTESİ (Görsel 3 Tablosu) */}
      {/* ─────────────────────────────────────────────────────────────────── */}
      {isOpen && (
        <div className="overflow-x-auto">
          {loading && visibleItems.length === 0 ? (
            <div className="p-8 text-center text-xs text-muted-foreground">
              Periyodik kontrol bilgileri yükleniyor...
            </div>
          ) : visibleItems.length === 0 ? (
            <div className="p-8 text-center text-xs text-muted-foreground">
              Kayıtlı periyodik kontrol veya açık bulgusu bulunan hastane bulunamadı.
            </div>
          ) : (
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="border-b bg-muted/20 text-muted-foreground text-[11px] font-semibold uppercase tracking-wider">
                  <th className="py-2.5 px-4 w-44">Hastane</th>
                  <th className="py-2.5 px-4">Periyodik Kontrol</th>
                  <th className="py-2.5 px-4 w-36">Açık Bulgu</th>
                  <th className="py-2.5 px-4 w-44 text-right">İşlemler</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/60">
                {visibleItems.map((item) => {
                  const rep = item.report;
                  const isUygun = rep?.result === 'Uygun';
                  const isUygunDegil = rep?.result === 'Uygun Değil';
                  const eqInfo = extractPeriodicEquipment(rep?.notes);
                  const firstDoc = Array.isArray(rep?.documents) && rep.documents.length > 0 ? rep.documents[0] : null;
                  const sDateStr = rep?.inspectionDate 
                    ? new Date(rep.inspectionDate).toLocaleDateString('tr-TR')
                    : (rep?.startDate ? new Date(rep.startDate).toLocaleDateString('tr-TR') : null);
                  const nextDateStr = rep?.nextInspectionDate 
                    ? new Date(rep.nextInspectionDate).toLocaleDateString('tr-TR')
                    : '—';

                  return (
                    <tr key={`${item.facility.id}-${rep?.id || 'empty'}`} className="hover:bg-muted/30 transition-colors">
                      
                      {/* 1. Hastane Adı */}
                      <td className="py-3 px-4 font-bold text-foreground">
                        {item.facility.shortName || item.facility.name}
                      </td>

                      {/* 2. Periyodik Kontrol Durumu ve Tarihleri (Görsel 3'teki tasarım) */}
                      <td className="py-3 px-4">
                        <div className="flex flex-col sm:flex-row sm:items-center gap-2">
                          <div className="flex items-center gap-2">
                            {sDateStr ? (
                              <span className="tabular-nums font-bold text-xs text-foreground">
                                {sDateStr}
                              </span>
                            ) : null}

                            {/* Sonuç Rozeti (Uygun Yeşil, Uygun Değil Kırmızı, Sonuç Yok Gri) */}
                            {rep ? (
                              <Badge 
                                className={`text-[10px] font-bold px-2 py-0.5 shadow-2xs flex items-center gap-1 ${
                                  isUygun 
                                    ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 border border-emerald-300 dark:border-emerald-800'
                                    : 'bg-red-500/15 text-red-700 dark:text-red-400 border border-red-300 dark:border-red-800'
                                }`}
                              >
                                {isUygun ? (
                                  <CheckCircle2 className="w-3 h-3 text-emerald-600" />
                                ) : (
                                  <AlertTriangle className="w-3 h-3 text-red-600" />
                                )}
                                {rep.result}
                              </Badge>
                            ) : (
                              <Badge 
                                variant="outline" 
                                className="text-[10px] font-normal text-amber-700 dark:text-amber-400 bg-amber-50 dark:bg-amber-950/30 border-amber-200"
                              >
                                Sonuç bilgisi yok
                              </Badge>
                            )}

                            {rep?.reportNo && (
                              <span className="text-[11px] tabular-nums text-muted-foreground hidden md:inline">
                                (#{rep.reportNo})
                              </span>
                            )}
                            {eqInfo.equipmentName && (
                              <Badge variant="secondary" className="text-[10px] font-medium">
                                {eqInfo.equipmentName}
                              </Badge>
                            )}
                          </div>

                          {/* Sonraki Kontrol Tarihi */}
                          <div className="flex items-center gap-1 text-[11px] text-muted-foreground">
                            <span>Sonraki:</span>
                            <span className={`tabular-nums font-semibold ${item.isOverdue ? 'text-red-600 dark:text-red-400' : 'text-foreground'}`}>
                              {nextDateStr}
                            </span>
                            {item.isOverdue ? (
                              <span className="text-[10px] text-red-600 font-bold ml-1">
                                (Süresi Geçti)
                              </span>
                            ) : isUygun && item.daysRemaining !== null ? (
                              <span className="text-[10px] text-emerald-700 dark:text-emerald-400 font-bold ml-1 tabular-nums">
                                ({item.daysRemaining} gün kaldı)
                              </span>
                            ) : null}
                          </div>
                        </div>
                      </td>

                      {/* 3. Açık Bulgu Sayısı */}
                      <td className="py-3 px-4">
                        <div className="flex flex-col">
                          <span className="font-bold text-foreground">
                            {item.openCount > 0 ? `${item.openCount} açık` : '0 açık'}
                          </span>
                          {item.openCriticalCount > 0 && (
                            <span className="text-[11px] font-bold text-red-600 dark:text-red-400">
                              {item.openCriticalCount} kritik
                            </span>
                          )}
                          {isUygunDegil && item.openCount === 0 && (
                            <span className="text-[10px] font-semibold text-amber-600 dark:text-amber-400">
                              Uygun olmayan madde girilmemiş
                            </span>
                          )}
                        </div>
                      </td>

                      {/* 4. Aksiyon Butonları: Doküman İkonu (Yeşil/Kırmızı), Düzenle (veya Rapor Ekle), Geçmiş (varsa), + Bulgu */}
                      <td className="py-3 px-4 text-right">
                        <div className="flex items-center justify-end gap-1.5">
                          {rep && (
                            firstDoc ? (
                              <a
                                href={firstDoc.url}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center justify-center h-7 w-7 rounded-md border border-emerald-500/40 bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 hover:bg-emerald-500/25 transition-colors"
                                title={`Rapor dokümanını aç (${firstDoc.name})`}
                              >
                                <FileText className="w-3.5 h-3.5" />
                              </a>
                            ) : (
                              <button
                                type="button"
                                onClick={() => {
                                  setAddModalFacilityId(item.facility.id);
                                  setReportToEdit(rep);
                                  setShowAddReportModal(true);
                                }}
                                className="inline-flex items-center justify-center h-7 w-7 rounded-md border border-red-500/40 bg-red-500/15 text-red-600 dark:text-red-400 hover:bg-red-500/25 transition-colors cursor-pointer"
                                title="Rapor dokümanı eksik — yüklemek için tıklayın"
                              >
                                <FileText className="w-3.5 h-3.5" />
                              </button>
                            )
                          )}

                          {rep ? (
                            <Button
                              variant="outline"
                              size="sm"
                              onClick={() => {
                                setAddModalFacilityId(item.facility.id);
                                setReportToEdit(rep);
                                setShowAddReportModal(true);
                              }}
                              className="h-7 px-2.5 text-xs font-medium"
                              title="Bu satırdaki periyodik kontrol raporunu düzenle / rapor dosyası ekle"
                            >
                              <Edit2 className="w-3 h-3 mr-1" />
                              Düzenle
                            </Button>
                          ) : (
                            <Button
                              variant="outline"
                              size="sm"
                              onClick={() => {
                                setReportToEdit(null);
                                setAddModalFacilityId(item.facility.id);
                                setShowAddReportModal(true);
                              }}
                              className="h-7 px-2.5 text-xs font-medium"
                            >
                              <Plus className="w-3 h-3 mr-1" />
                              Rapor Ekle
                            </Button>
                          )}

                          {item.reportCount && item.reportCount > 1 && (
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={() => setHistoryFacility({ id: item.facility.id, name: item.facility.shortName || item.facility.name })}
                              className="h-7 px-2 text-xs text-muted-foreground hover:text-foreground"
                              title="Önceki periyodik kontrol geçmişini gör"
                            >
                              <History className="w-3.5 h-3.5 mr-1" />
                              {item.reportCount}
                            </Button>
                          )}

                          {/* + Bulgu Butonu */}
                          <Button
                            size="sm"
                            onClick={() => onOpenAddFinding(item.facility.id, rep?.id, eqInfo.equipmentName || undefined)}
                            className="h-7 px-2.5 text-xs font-semibold bg-primary/10 text-primary hover:bg-primary hover:text-white border border-primary/20 transition-all"
                          >
                            <Plus className="w-3 h-3 mr-1" />
                            {isUygunDegil && item.openCount === 0 ? 'Madde Ekle' : 'Bulgu'}
                          </Button>
                        </div>
                      </td>

                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>
      )}

      {/* Rapor Ekle / Düzenle Modalı */}
      {showAddReportModal && (
        <PeriodicReportModal
          sheetType={sheetType}
          sheetTitle={sheetTitle}
          facilities={facilities}
          defaultFacilityId={addModalFacilityId || (selectedFacilityId !== 'ALL' ? selectedFacilityId : undefined)}
          reportToEdit={reportToEdit}
          onClose={() => {
            setShowAddReportModal(false);
            setReportToEdit(null);
            setAddModalFacilityId(undefined);
          }}
          onSuccess={() => {
            fetchSummary();
          }}
          onRequestAddFinding={(facId, repId, eqName) => {
            setNonConformityPrompt({ facilityId: facId, reportId: repId, equipmentName: eqName });
          }}
        />
      )}

      {/* Uygun Değil Sonrası Uygun Olmayan Madde Girişi Uyarısı */}
      <Dialog
        open={Boolean(nonConformityPrompt)}
        onOpenChange={(open) => {
          if (!open) setNonConformityPrompt(null);
        }}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-red-600 dark:text-red-400">
              <AlertTriangle className="w-5 h-5" />
              Uygun Olmayan Maddeleri Girin
            </DialogTitle>
            <DialogDescription>
              {sheetTitle} periyodik kontrol sonucu <strong>&ldquo;Uygun Değil&rdquo;</strong> olarak kaydedildi.
              Tespit edilen uygunsuz maddeleri şimdi bulgu olarak eklemek ister misiniz?
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="gap-2 sm:gap-2">
            <Button type="button" variant="outline" size="sm" onClick={() => setNonConformityPrompt(null)}>
              Daha Sonra
            </Button>
            <Button
              type="button"
              size="sm"
              onClick={() => {
                if (nonConformityPrompt) {
                  onOpenAddFinding(
                    nonConformityPrompt.facilityId,
                    nonConformityPrompt.reportId,
                    nonConformityPrompt.equipmentName
                  );
                  setNonConformityPrompt(null);
                }
              }}
            >
              <Plus className="w-3.5 h-3.5 mr-1" />
              Uygun Olmayan Madde Ekle
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Rapor Geçmişi Modalı */}
      {historyFacility && (
        <PeriodicReportHistoryModal
          facilityId={historyFacility.id}
          facilityName={historyFacility.name}
          sheetType={sheetType}
          sheetTitle={sheetTitle}
          onClose={() => setHistoryFacility(null)}
          onEditReport={(rep) => {
            setReportToEdit(rep);
            setShowAddReportModal(true);
          }}
          onRefresh={fetchSummary}
        />
      )}

      {/* Toplu PK PDF İçe Aktar Modalı */}
      <BulkPeriodicPdfModal
        open={showBulkImportModal}
        onClose={() => setShowBulkImportModal(false)}
        facilities={facilities}
        defaultFacilityId={selectedFacilityId}
        onSuccess={fetchSummary}
      />

    </div>
  );
};
