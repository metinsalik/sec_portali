import React, { useState, useEffect, useMemo } from 'react';
import { useOutletContext } from 'react-router-dom';
import {
  Clock,
  Building2,
  AlertTriangle,
  RotateCcw,
  Check,
  Filter,
  ShieldAlert,
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { type ImprovementRecord, type FacilityOption } from './types';
import { ImprovementTable } from './ImprovementTable';

const API = import.meta.env.VITE_API_URL || '';

const RISK_OPTIONS = [
  {
    key: 'ALL',
    label: 'Tümü',
    dotClass: 'bg-slate-500',
    badgeClass: 'bg-slate-100 text-slate-800 dark:bg-slate-800 dark:text-slate-200',
    activeClass: 'border-slate-900 bg-slate-900 text-white dark:border-slate-100 dark:bg-slate-100 dark:text-slate-900',
  },
  {
    key: 'Kritik',
    label: 'Kritik',
    dotClass: 'bg-red-700',
    badgeClass: 'bg-red-500/15 text-red-700 dark:text-red-300',
    activeClass: 'border-red-600 bg-red-600 text-white',
  },
  {
    key: 'Yüksek',
    label: 'Yüksek',
    dotClass: 'bg-orange-500',
    badgeClass: 'bg-orange-500/15 text-orange-700 dark:text-orange-300',
    activeClass: 'border-orange-600 bg-orange-600 text-white',
  },
  {
    key: 'Önemli',
    label: 'Önemli',
    dotClass: 'bg-amber-500',
    badgeClass: 'bg-amber-500/15 text-amber-700 dark:text-amber-300',
    activeClass: 'border-amber-600 bg-amber-600 text-white',
  },
  {
    key: 'Olası',
    label: 'Olası',
    dotClass: 'bg-yellow-500',
    badgeClass: 'bg-yellow-500/15 text-yellow-700 dark:text-yellow-300',
    activeClass: 'border-yellow-600 bg-yellow-600 text-white',
  },
  {
    key: 'Önemsiz',
    label: 'Önemsiz',
    dotClass: 'bg-slate-400',
    badgeClass: 'bg-slate-500/15 text-slate-600 dark:text-slate-400',
    activeClass: 'border-slate-600 bg-slate-600 text-white',
  },
] as const;

export const OverdueFindingsPage: React.FC = () => {
  const { selectedFacilityId, facilities } = useOutletContext<{
    selectedFacilityId: string;
    setSelectedFacilityId?: (id: string) => void;
    facilities: FacilityOption[];
  }>();

  const [records, setRecords] = useState<ImprovementRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedFacilityIds, setSelectedFacilityIds] = useState<string[]>([]);
  const [selectedRiskFilter, setSelectedRiskFilter] = useState<string>('ALL');
  const [selectedStatusFilter, setSelectedStatusFilter] = useState<'ALL' | 'Başlamadı' | 'Devam Ediyor' | 'Açık'>('ALL');

  const fetchOverdueRecords = async () => {
    try {
      setLoading(true);
      const token = localStorage.getItem('token');
      const url = `${API}/api/operations/improvements/overdue?facilityId=${selectedFacilityId}`;
      const res = await fetch(url, {
        headers: { Authorization: token ? `Bearer ${token}` : '' },
      });
      const json = await res.json();
      if (json.success) {
        setRecords(json.data || []);
      }
    } catch (err) {
      console.error('Error fetching overdue records:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    setSelectedFacilityIds([]);
    fetchOverdueRecords();
  }, [selectedFacilityId]);

  const toggleFacility = (facId: string) => {
    setSelectedFacilityIds((prev) =>
      prev.includes(facId) ? prev.filter((id) => id !== facId) : [...prev, facId]
    );
  };

  const normalizeStatus = (status?: string | null): 'Başlamadı' | 'Devam Ediyor' | 'Açık' => {
    const s = (status || '').trim();
    if (s === 'Devam Ediyor') return 'Devam Ediyor';
    if (s === 'Açık') return 'Açık';
    return 'Başlamadı';
  };

  // Seçili tesislere ve duruma göre kapsam (Risk sayaçları için)
  const facilityScopedRecords = useMemo(() => {
    return records.filter((r) => {
      if (selectedFacilityIds.length > 0 && !selectedFacilityIds.includes(r.facilityId)) {
        return false;
      }
      if (selectedStatusFilter !== 'ALL' && normalizeStatus(r.status) !== selectedStatusFilter) {
        return false;
      }
      return true;
    });
  }, [records, selectedFacilityIds, selectedStatusFilter]);

  // Durum seviyesi kırılım sayaçları (seçili tesis + risk filtresine göre)
  const statusCounts = useMemo(() => {
    const counts = { ALL: 0, 'Başlamadı': 0, 'Devam Ediyor': 0, 'Açık': 0 };
    records.forEach((r) => {
      if (selectedFacilityIds.length > 0 && !selectedFacilityIds.includes(r.facilityId)) return;
      if (selectedRiskFilter !== 'ALL' && (r.riskScore || '').trim() !== selectedRiskFilter) return;
      counts.ALL++;
      const st = normalizeStatus(r.status);
      counts[st]++;
    });
    return counts;
  }, [records, selectedFacilityIds, selectedRiskFilter]);

  // Risk seviyesi kırılım sayaçları
  const riskCounts = useMemo(() => {
    const counts: Record<string, number> = {
      ALL: facilityScopedRecords.length,
      Kritik: 0,
      Yüksek: 0,
      Önemli: 0,
      Olası: 0,
      Önemsiz: 0,
    };
    facilityScopedRecords.forEach((r) => {
      const rs = (r.riskScore || '').trim();
      if (counts[rs] !== undefined) {
        counts[rs]++;
      }
    });
    return counts;
  }, [facilityScopedRecords]);

  // Seçili risk filtresine göre tesis özet kartları
  const facilityCards = useMemo(() => {
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const todayMs = today.getTime();

    const riskScoped = records.filter((r) => {
      if (selectedRiskFilter !== 'ALL' && (r.riskScore || '').trim() !== selectedRiskFilter) {
        return false;
      }
      if (selectedStatusFilter !== 'ALL' && normalizeStatus(r.status) !== selectedStatusFilter) {
        return false;
      }
      return true;
    });

    const map: Record<
      string,
      {
        facilityId: string;
        facilityName: string;
        count: number;
        criticalCount: number;
        highCount: number;
        mediumCount: number;
        maxOverdueDays: number;
      }
    > = {};

    riskScoped.forEach((r) => {
      const fName = r.facility?.shortName || r.facility?.name || r.facilityId;
      if (!map[r.facilityId]) {
        map[r.facilityId] = {
          facilityId: r.facilityId,
          facilityName: fName,
          count: 0,
          criticalCount: 0,
          highCount: 0,
          mediumCount: 0,
          maxOverdueDays: 0,
        };
      }
      const entry = map[r.facilityId];
      entry.count++;
      if (r.riskScore === 'Kritik') entry.criticalCount++;
      else if (r.riskScore === 'Yüksek') entry.highCount++;
      else if (r.riskScore === 'Önemli') entry.mediumCount++;

      if (r.dueDate) {
        const due = new Date(r.dueDate);
        due.setHours(0, 0, 0, 0);
        const diffDays = Math.max(1, Math.floor((todayMs - due.getTime()) / (1000 * 60 * 60 * 24)));
        if (diffDays > entry.maxOverdueDays) entry.maxOverdueDays = diffDays;
      }
    });

    return Object.values(map).sort((a, b) => b.count - a.count);
  }, [records, selectedRiskFilter, selectedStatusFilter]);

  // Hem çoklu tesis, hem risk hem durum filtresi uygulanmış son tablo listesi
  const visibleRecords = useMemo(() => {
    return records.filter((r) => {
      if (selectedFacilityIds.length > 0 && !selectedFacilityIds.includes(r.facilityId)) {
        return false;
      }
      if (selectedRiskFilter !== 'ALL' && (r.riskScore || '').trim() !== selectedRiskFilter) {
        return false;
      }
      if (selectedStatusFilter !== 'ALL' && normalizeStatus(r.status) !== selectedStatusFilter) {
        return false;
      }
      return true;
    });
  }, [records, selectedFacilityIds, selectedRiskFilter, selectedStatusFilter]);

  const hasFilters = selectedFacilityIds.length > 0 || selectedRiskFilter !== 'ALL' || selectedStatusFilter !== 'ALL';

  return (
    <div className="space-y-4 max-w-7xl mx-auto pb-12">
      {/* Sayfa Başlığı */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-amber-100 dark:bg-amber-950/60 text-amber-600 dark:text-amber-400 flex items-center justify-center font-bold shrink-0">
            <Clock className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-xl font-bold text-slate-900 dark:text-white tracking-tight flex items-center gap-2">
              Termin Tarihi Geçmiş İşler
              <span className="text-xs px-2.5 py-0.5 rounded-full bg-red-600 text-white tabular-nums font-bold">
                {visibleRecords.length}
              </span>
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Tüm modül ve sekmelerde termin tarihi geçmiş, henüz tamamlanmamış bulguların risk ve tesis bazlı takip listesi.
            </p>
          </div>
        </div>

        {hasFilters && (
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              setSelectedFacilityIds([]);
              setSelectedRiskFilter('ALL');
              setSelectedStatusFilter('ALL');
            }}
            className="h-8 text-xs font-semibold gap-1.5 self-start sm:self-auto"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Filtreleri Temizle ({records.length})
          </Button>
        )}
      </div>

      {/* 1. RİSK SEVİYESİ DAĞILIMI VE FİLTRE BARI */}
      <div className="bg-card border border-border/80 rounded-2xl p-4 shadow-xs space-y-3">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div className="flex items-center gap-2 text-xs font-bold text-foreground">
            <ShieldAlert className="w-4 h-4 text-red-600 dark:text-red-400" />
            <span>Risk Seviyesine Göre Geciken İşler</span>
          </div>
          <span className="text-[11px] text-muted-foreground">
            Risk seviyesine tıklayarak tesis kartlarını ve listeyi filtreleyebilirsiniz
          </span>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
          {RISK_OPTIONS.map((opt) => {
            const count = riskCounts[opt.key] || 0;
            const isActive = selectedRiskFilter === opt.key;
            return (
              <button
                key={opt.key}
                type="button"
                onClick={() =>
                  setSelectedRiskFilter((prev) => (prev === opt.key && opt.key !== 'ALL' ? 'ALL' : opt.key))
                }
                className={cn(
                  'p-3 rounded-xl border text-left transition-all cursor-pointer flex items-center justify-between gap-2',
                  isActive
                    ? opt.activeClass
                    : 'border-border/80 bg-background hover:bg-muted/40 text-foreground'
                )}
              >
                <div className="flex items-center gap-2 min-w-0">
                  <span
                    className={cn(
                      'w-2.5 h-2.5 rounded-full shrink-0',
                      isActive ? 'bg-white dark:bg-slate-900' : opt.dotClass
                    )}
                  />
                  <span className="text-xs font-bold truncate">{opt.label}</span>
                </div>
                <span
                  className={cn(
                    'text-sm font-extrabold tabular-nums px-2 py-0.5 rounded-md',
                    isActive ? 'bg-white/20 text-current' : opt.badgeClass
                  )}
                >
                  {count}
                </span>
              </button>
            );
          })}
        </div>

        {/* Durum Ayrımı (Başlamadı / Devam Ediyor) */}
        <div className="pt-2 border-t border-border/60 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-xs font-bold text-foreground">
            <Filter className="w-3.5 h-3.5 text-muted-foreground" />
            <span>Duruma Göre Filtrele:</span>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {(
              [
                { key: 'ALL', label: 'Tüm Durumlar', active: 'bg-slate-900 text-white border-slate-900 dark:bg-slate-100 dark:text-slate-900' },
                { key: 'Başlamadı', label: 'Başlamadı', active: 'bg-amber-600 text-white border-amber-600' },
                { key: 'Devam Ediyor', label: 'Devam Ediyor', active: 'bg-blue-600 text-white border-blue-600' },
                ...(statusCounts['Açık'] > 0
                  ? [{ key: 'Açık' as const, label: 'Açık', active: 'bg-sky-600 text-white border-sky-600' }]
                  : []),
              ] as const
            ).map((st) => {
              const isStActive = selectedStatusFilter === st.key;
              const cnt = statusCounts[st.key] || 0;
              return (
                <button
                  key={st.key}
                  type="button"
                  onClick={() =>
                    setSelectedStatusFilter((prev) => (prev === st.key && st.key !== 'ALL' ? 'ALL' : st.key))
                  }
                  className={cn(
                    'px-3 py-1.5 rounded-lg border text-xs font-bold transition-all cursor-pointer flex items-center gap-2',
                    isStActive
                      ? st.active
                      : 'border-border/80 bg-background hover:bg-muted/40 text-foreground'
                  )}
                >
                  <span>{st.label}</span>
                  <span
                    className={cn(
                      'px-1.5 py-0.5 rounded text-[11px] tabular-nums',
                      isStActive ? 'bg-white/20 text-current' : 'bg-muted text-muted-foreground'
                    )}
                  >
                    {cnt}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* 2. ÇOKLU TESİS SEÇİMİ VE ÖZET KARTLARI */}
      {facilityCards.length > 0 && (
        <div className="bg-card border border-border/80 rounded-2xl p-4 shadow-xs space-y-3">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <div className="flex items-center gap-2 text-xs font-bold text-foreground">
              <Building2 className="w-4 h-4 text-primary" />
              <span>
                Tesis Bazlı Dağılım ({facilityCards.length} Tesis)
              </span>
              {selectedFacilityIds.length > 0 && (
                <Badge variant="secondary" className="text-[11px] font-bold">
                  <Filter className="w-3 h-3 mr-1" />
                  {selectedFacilityIds.length} tesis seçili
                </Badge>
              )}
            </div>
            <div className="flex items-center gap-2">
              {selectedFacilityIds.length > 0 && (
                <button
                  type="button"
                  onClick={() => setSelectedFacilityIds([])}
                  className="text-[11px] font-semibold text-primary hover:underline cursor-pointer"
                >
                  Tesis Seçimini Temizle
                </button>
              )}
              <span className="text-[11px] text-muted-foreground hidden sm:inline">
                Birden fazla tesis seçmek için kartlara tıklayın
              </span>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
            {facilityCards.map((fac) => {
              const isSelected = selectedFacilityIds.includes(fac.facilityId);
              return (
                <button
                  key={fac.facilityId}
                  type="button"
                  onClick={() => toggleFacility(fac.facilityId)}
                  className={cn(
                    'text-left p-3 rounded-xl border transition-all cursor-pointer flex flex-col justify-between gap-2 relative',
                    isSelected
                      ? 'border-primary bg-primary/5 ring-2 ring-primary/25'
                      : 'border-border/80 bg-background hover:bg-muted/40'
                  )}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <span
                        className={cn(
                          'w-4 h-4 rounded border flex items-center justify-center shrink-0 transition-colors',
                          isSelected
                            ? 'bg-primary border-primary text-primary-foreground'
                            : 'border-muted-foreground/40 bg-background'
                        )}
                      >
                        {isSelected && <Check className="w-3 h-3" />}
                      </span>
                      <span
                        className="text-xs font-bold text-foreground leading-snug line-clamp-1"
                        title={fac.facilityName}
                      >
                        {fac.facilityName}
                      </span>
                    </div>
                    <Badge className="bg-red-600 hover:bg-red-600 text-white text-[11px] font-bold tabular-nums shrink-0">
                      {fac.count}
                    </Badge>
                  </div>

                  <div className="flex items-center justify-between text-[11px] text-muted-foreground pl-5">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      {fac.criticalCount > 0 && (
                        <span className="text-red-600 dark:text-red-400 font-semibold">
                          {fac.criticalCount} Kritik
                        </span>
                      )}
                      {fac.highCount > 0 && (
                        <span className="text-orange-600 dark:text-orange-400 font-semibold">
                          {fac.highCount} Yüksek
                        </span>
                      )}
                      {fac.mediumCount > 0 && (
                        <span className="text-amber-600 dark:text-amber-400 font-semibold">
                          {fac.mediumCount} Önemli
                        </span>
                      )}
                      {fac.criticalCount === 0 && fac.highCount === 0 && fac.mediumCount === 0 && (
                        <span>Diğer riskler</span>
                      )}
                    </div>
                    <span className="flex items-center gap-1 text-red-600 dark:text-red-400 font-semibold tabular-nums shrink-0">
                      <AlertTriangle className="w-3 h-3" />
                      {fac.maxOverdueDays} gün
                    </span>
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* 3. TERMİNİ GEÇMİŞ BULGULAR TABLOSU */}
      <ImprovementTable
        records={visibleRecords}
        loading={loading}
        sheetTitle="Termin Tarihi Geçmiş İşler"
        sheetType="OVERDUE"
        onRefresh={fetchOverdueRecords}
        facilities={facilities}
        selectedFacilityId={
          selectedFacilityIds.length === 1 ? selectedFacilityIds[0] : selectedFacilityId
        }
        hideCreateButton
      />
    </div>
  );
};
