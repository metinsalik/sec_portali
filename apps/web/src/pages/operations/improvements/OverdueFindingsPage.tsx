import React, { useState, useEffect, useMemo } from 'react';
import { useOutletContext } from 'react-router-dom';
import { Clock, Building2, AlertTriangle, RotateCcw } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { type ImprovementRecord, type FacilityOption } from './types';
import { ImprovementTable } from './ImprovementTable';

const API = import.meta.env.VITE_API_URL || '';

interface OverdueFacilitySummary {
  facilityId: string;
  facilityName: string;
  count: number;
  criticalCount: number;
  highCount: number;
  maxOverdueDays: number;
}

export const OverdueFindingsPage: React.FC = () => {
  const { selectedFacilityId, setSelectedFacilityId, facilities } = useOutletContext<{
    selectedFacilityId: string;
    setSelectedFacilityId?: (id: string) => void;
    facilities: FacilityOption[];
  }>();

  const [records, setRecords] = useState<ImprovementRecord[]>([]);
  const [facilitySummary, setFacilitySummary] = useState<OverdueFacilitySummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [localFacilityFilter, setLocalFacilityFilter] = useState<string>('ALL');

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
        setFacilitySummary(json.facilitySummary || []);
      }
    } catch (err) {
      console.error('Error fetching overdue records:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    setLocalFacilityFilter('ALL');
    fetchOverdueRecords();
  }, [selectedFacilityId]);

  const visibleRecords = useMemo(() => {
    if (localFacilityFilter === 'ALL') return records;
    return records.filter((r) => r.facilityId === localFacilityFilter);
  }, [records, localFacilityFilter]);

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
                {records.length}
              </span>
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Tüm modül ve sekmelerde termin tarihi geçmiş, henüz tamamlanmamış bulguların tesis bazlı takip listesi.
            </p>
          </div>
        </div>

        {localFacilityFilter !== 'ALL' && (
          <Button
            variant="outline"
            size="sm"
            onClick={() => setLocalFacilityFilter('ALL')}
            className="h-8 text-xs font-semibold gap-1.5 self-start sm:self-auto"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Tüm Tesisleri Göster ({records.length})
          </Button>
        )}
      </div>

      {/* Tesis Bazlı Özet Kartları */}
      {facilitySummary.length > 0 && (
        <div className="bg-card border border-border/80 rounded-2xl p-4 shadow-xs space-y-3">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <div className="flex items-center gap-2 text-xs font-bold text-foreground">
              <Building2 className="w-4 h-4 text-primary" />
              <span>Tesis Bazlı Termini Geçen Bulgu Dağılımı ({facilitySummary.length} Tesis)</span>
            </div>
            <span className="text-[11px] text-muted-foreground">
              Tesis kartına tıklayarak aşağıdaki listeyi o tesise göre filtreleyebilirsiniz
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
            {facilitySummary.map((fac) => {
              const isSelected = localFacilityFilter === fac.facilityId;
              return (
                <button
                  key={fac.facilityId}
                  type="button"
                  onClick={() =>
                    setLocalFacilityFilter((prev) =>
                      prev === fac.facilityId ? 'ALL' : fac.facilityId
                    )
                  }
                  className={cn(
                    'text-left p-3 rounded-xl border transition-all cursor-pointer flex flex-col justify-between gap-2',
                    isSelected
                      ? 'border-red-500 bg-red-500/5 ring-2 ring-red-500/25'
                      : 'border-border/80 bg-background hover:bg-muted/40'
                  )}
                >
                  <div className="flex items-start justify-between gap-2">
                    <span className="text-xs font-bold text-foreground leading-snug line-clamp-1" title={fac.facilityName}>
                      {fac.facilityName}
                    </span>
                    <Badge className="bg-red-600 hover:bg-red-600 text-white text-[11px] font-bold tabular-nums shrink-0">
                      {fac.count}
                    </Badge>
                  </div>

                  <div className="flex items-center justify-between text-[11px] text-muted-foreground">
                    <div className="flex items-center gap-1.5">
                      {fac.criticalCount > 0 && (
                        <span className="text-red-600 dark:text-red-400 font-semibold">
                          {fac.criticalCount} Kritik
                        </span>
                      )}
                      {fac.highCount > 0 && (
                        <span className="text-amber-600 dark:text-amber-400 font-semibold">
                          {fac.highCount} Yüksek
                        </span>
                      )}
                      {fac.criticalCount === 0 && fac.highCount === 0 && (
                        <span>Diğer riskler</span>
                      )}
                    </div>
                    <span className="flex items-center gap-1 text-red-600 dark:text-red-400 font-semibold tabular-nums">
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

      {/* Termini Geçmiş Bulgular Tablosu */}
      <ImprovementTable
        records={visibleRecords}
        loading={loading}
        sheetTitle="Termin Tarihi Geçmiş İşler"
        sheetType="OVERDUE"
        onRefresh={fetchOverdueRecords}
        facilities={facilities}
        selectedFacilityId={
          localFacilityFilter !== 'ALL' ? localFacilityFilter : selectedFacilityId
        }
        hideCreateButton
      />
    </div>
  );
};
