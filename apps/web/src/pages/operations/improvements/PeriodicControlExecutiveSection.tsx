import React, { useState, useMemo } from 'react';
import {
  ShieldCheck,
  ChevronDown,
  ChevronRight,
  Wrench,
  Zap,
  Flame,
  Building2,
  CheckCircle2,
  AlertTriangle,
  Filter,
  BarChart3,
  ExternalLink,
  Layers,
} from 'lucide-react';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
  Legend,
} from 'recharts';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

export interface PeriodicControlExecutiveItem {
  id: string;
  facilityId: string;
  facilityName: string;
  moduleGroup: 'MEKANIK' | 'ELEKTRIK' | 'YANGIN';
  sheetType: string;
  reportCategory: string;
  equipmentName: string;
  reportNo?: string | null;
  inspectionDate?: string | null;
  nextInspectionDate?: string | null;
  result: 'Uygun' | 'Uygun Değil' | string;
  openFindingsCount?: number;
}

interface PeriodicControlExecutiveSectionProps {
  items: PeriodicControlExecutiveItem[];
  selectedFacilityIds: string[];
  onSelectSheetAndFacility?: (sheetType: string, facilityId: string) => void;
}

const MODULE_META = [
  {
    key: 'MEKANIK' as const,
    label: 'Mekanik',
    icon: Wrench,
    accent: 'text-cyan-600 dark:text-cyan-400',
    bgSoft: 'bg-cyan-500/10 border-cyan-500/30',
    ringActive: 'ring-2 ring-cyan-500/40 border-cyan-500',
  },
  {
    key: 'ELEKTRIK' as const,
    label: 'Elektrik',
    icon: Zap,
    accent: 'text-amber-600 dark:text-amber-400',
    bgSoft: 'bg-amber-500/10 border-amber-500/30',
    ringActive: 'ring-2 ring-amber-500/40 border-amber-500',
  },
  {
    key: 'YANGIN' as const,
    label: 'Yangın Güvenliği',
    icon: Flame,
    accent: 'text-red-600 dark:text-red-400',
    bgSoft: 'bg-red-500/10 border-red-500/30',
    ringActive: 'ring-2 ring-red-500/40 border-red-500',
  },
];

export const PeriodicControlExecutiveSection: React.FC<PeriodicControlExecutiveSectionProps> = ({
  items,
  selectedFacilityIds,
  onSelectSheetAndFacility,
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const [selectedModule, setSelectedModule] = useState<'ALL' | 'MEKANIK' | 'ELEKTRIK' | 'YANGIN'>('ALL');
  const [resultFilter, setResultFilter] = useState<'ALL' | 'Uygun' | 'Uygun Değil'>('ALL');
  const [categoryFilter, setCategoryFilter] = useState<string>('ALL');
  const [viewMode, setViewMode] = useState<'BY_MODULE' | 'BY_FACILITY'>('BY_MODULE');

  const [expandedModules, setExpandedModules] = useState<Record<string, boolean>>({
    MEKANIK: true,
    ELEKTRIK: true,
    YANGIN: true,
  });
  const [expandedCategories, setExpandedCategories] = useState<Record<string, boolean>>({});
  const [expandedFacilities, setExpandedFacilities] = useState<Record<string, boolean>>({});

  // Tesis filtresine göre temel liste
  const facilityScopedItems = useMemo(() => {
    if (!selectedFacilityIds || selectedFacilityIds.length === 0) return items;
    return items.filter((i) => selectedFacilityIds.includes(i.facilityId));
  }, [items, selectedFacilityIds]);

  // Mevcut rapor kategorileri (dropdown için)
  const availableCategories = useMemo(() => {
    const scoped =
      selectedModule === 'ALL'
        ? facilityScopedItems
        : facilityScopedItems.filter((i) => i.moduleGroup === selectedModule);
    const set = new Set<string>();
    scoped.forEach((i) => {
      if (i.reportCategory) set.add(i.reportCategory);
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'tr'));
  }, [facilityScopedItems, selectedModule]);

  // Tüm filtreler uygulanmış liste
  const filteredItems = useMemo(() => {
    return facilityScopedItems.filter((item) => {
      if (selectedModule !== 'ALL' && item.moduleGroup !== selectedModule) return false;
      if (resultFilter !== 'ALL' && item.result !== resultFilter) return false;
      if (categoryFilter !== 'ALL' && item.reportCategory !== categoryFilter) return false;
      return true;
    });
  }, [facilityScopedItems, selectedModule, resultFilter, categoryFilter]);

  // Genel özet sayaçlar (filtreli & toplam)
  const overallStats = useMemo(() => {
    const facilitySet = new Set(filteredItems.map((i) => i.facilityId));
    const total = filteredItems.length;
    const compliant = filteredItems.filter((i) => i.result === 'Uygun').length;
    const nonCompliant = filteredItems.filter((i) => i.result === 'Uygun Değil').length;
    const rate = total > 0 ? Math.round((compliant / total) * 100) : 0;
    return {
      facilityCount: facilitySet.size,
      total,
      compliant,
      nonCompliant,
      rate,
    };
  }, [filteredItems]);

  // 3 Ana Modül Kartı & Grafik Verisi (tesis filtresi + sonuç filtresi uygulanmış, modül filtresi hariç ki tüm 3 kart görünsün)
  const moduleStats = useMemo(() => {
    return MODULE_META.map((meta) => {
      const modItems = facilityScopedItems.filter((i) => {
        if (i.moduleGroup !== meta.key) return false;
        if (resultFilter !== 'ALL' && i.result !== resultFilter) return false;
        return true;
      });
      const facCount = new Set(modItems.map((i) => i.facilityId)).size;
      const total = modItems.length;
      const compliant = modItems.filter((i) => i.result === 'Uygun').length;
      const nonCompliant = modItems.filter((i) => i.result === 'Uygun Değil').length;
      const rate = total > 0 ? Math.round((compliant / total) * 100) : 0;
      return {
        ...meta,
        facilityCount: facCount,
        total,
        compliant,
        nonCompliant,
        rate,
      };
    });
  }, [facilityScopedItems, resultFilter]);

  const moduleChartData = useMemo(
    () =>
      moduleStats.map((m) => ({
        name: m.label,
        Uygun: m.compliant,
        'Uygun Değil': m.nonCompliant,
      })),
    [moduleStats]
  );

  // Rapor kategorilerine göre grafik verisi (en çok uygunsuz veya en çok rapor içeren ilk 8 kategori)
  const categoryChartData = useMemo(() => {
    const map: Record<string, { name: string; Uygun: number; 'Uygun Değil': number; total: number }> = {};
    filteredItems.forEach((item) => {
      const cat = item.reportCategory || 'Diğer';
      if (!map[cat]) {
        map[cat] = { name: cat, Uygun: 0, 'Uygun Değil': 0, total: 0 };
      }
      map[cat].total++;
      if (item.result === 'Uygun Değil') map[cat]['Uygun Değil']++;
      else map[cat].Uygun++;
    });
    return Object.values(map)
      .sort((a, b) => b['Uygun Değil'] - a['Uygun Değil'] || b.total - a.total)
      .slice(0, 8);
  }, [filteredItems]);

  // Modül -> Rapor Kategorisi -> Öğeler kırılımı
  const groupedByModule = useMemo(() => {
    return MODULE_META.filter((m) => selectedModule === 'ALL' || m.key === selectedModule).map((meta) => {
      const modItems = filteredItems.filter((i) => i.moduleGroup === meta.key);
      const catMap: Record<
        string,
        {
          category: string;
          items: PeriodicControlExecutiveItem[];
          facilityCount: number;
          compliant: number;
          nonCompliant: number;
          openFindings: number;
        }
      > = {};

      modItems.forEach((item) => {
        const cat = item.reportCategory || 'Diğer';
        if (!catMap[cat]) {
          catMap[cat] = {
            category: cat,
            items: [],
            facilityCount: 0,
            compliant: 0,
            nonCompliant: 0,
            openFindings: 0,
          };
        }
        catMap[cat].items.push(item);
        if (item.result === 'Uygun Değil') catMap[cat].nonCompliant++;
        else catMap[cat].compliant++;
        catMap[cat].openFindings += item.openFindingsCount || 0;
      });

      const categories = Object.values(catMap)
        .map((c) => ({
          ...c,
          facilityCount: new Set(c.items.map((x) => x.facilityId)).size,
        }))
        .sort((a, b) => b.nonCompliant - a.nonCompliant || b.items.length - a.items.length);

      const facCount = new Set(modItems.map((i) => i.facilityId)).size;
      const compliant = modItems.filter((i) => i.result === 'Uygun').length;
      const nonCompliant = modItems.filter((i) => i.result === 'Uygun Değil').length;

      return {
        ...meta,
        facilityCount: facCount,
        total: modItems.length,
        compliant,
        nonCompliant,
        categories,
      };
    });
  }, [filteredItems, selectedModule]);

  // Tesis -> Öğeler kırılımı
  const groupedByFacility = useMemo(() => {
    const facMap: Record<
      string,
      {
        facilityId: string;
        facilityName: string;
        items: PeriodicControlExecutiveItem[];
        compliant: number;
        nonCompliant: number;
        openFindings: number;
        byModule: Record<'MEKANIK' | 'ELEKTRIK' | 'YANGIN', { ok: number; nok: number }>;
      }
    > = {};

    filteredItems.forEach((item) => {
      if (!facMap[item.facilityId]) {
        facMap[item.facilityId] = {
          facilityId: item.facilityId,
          facilityName: item.facilityName,
          items: [],
          compliant: 0,
          nonCompliant: 0,
          openFindings: 0,
          byModule: {
            MEKANIK: { ok: 0, nok: 0 },
            ELEKTRIK: { ok: 0, nok: 0 },
            YANGIN: { ok: 0, nok: 0 },
          },
        };
      }
      const entry = facMap[item.facilityId];
      entry.items.push(item);
      if (item.result === 'Uygun Değil') {
        entry.nonCompliant++;
        entry.byModule[item.moduleGroup].nok++;
      } else {
        entry.compliant++;
        entry.byModule[item.moduleGroup].ok++;
      }
      entry.openFindings += item.openFindingsCount || 0;
    });

    return Object.values(facMap).sort(
      (a, b) => b.nonCompliant - a.nonCompliant || b.items.length - a.items.length
    );
  }, [filteredItems]);

  if (items.length === 0) return null;

  return (
    <div className="bg-card text-card-foreground border border-border/80 rounded-2xl shadow-xs overflow-hidden">
      {/* ─────────────────────────────────────────────────────────────────── */}
      {/* KAPANIP AÇILABİLİR ANA BAŞLIK                                      */}
      {/* ─────────────────────────────────────────────────────────────────── */}
      <button
        type="button"
        onClick={() => setIsOpen((prev) => !prev)}
        className="w-full p-4 sm:p-5 flex flex-wrap items-center justify-between gap-3 hover:bg-muted/30 transition-colors text-left cursor-pointer select-none"
      >
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-primary/10 text-primary border border-primary/20 flex items-center justify-center shrink-0">
            <ShieldCheck className="w-5 h-5" />
          </div>
          <div>
            <h3 className="text-sm sm:text-base font-bold text-foreground tracking-tight">
              Periyodik Kontroller (PK) — Tesis ve Modül Özeti
            </h3>
            <p className="text-xs text-muted-foreground mt-0.5">
              Mekanik, Elektrik ve Yangın Güvenliği periyodik kontrol uygunluk dağılımı ve alt kırılımları
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <Badge variant="outline" className="text-xs font-semibold gap-1">
            <Building2 className="w-3 h-3" />
            {overallStats.facilityCount} Tesis
          </Badge>
          <Badge variant="secondary" className="text-xs font-semibold">
            {overallStats.total} Rapor
          </Badge>
          <Badge className="text-xs font-bold bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30 hover:bg-emerald-500/20">
            <CheckCircle2 className="w-3 h-3 mr-1" />
            {overallStats.compliant} Uygun
          </Badge>
          <Badge className="text-xs font-bold bg-red-500/15 text-red-700 dark:text-red-300 border border-red-500/30 hover:bg-red-500/20">
            <AlertTriangle className="w-3 h-3 mr-1" />
            {overallStats.nonCompliant} Uygun Değil
          </Badge>
          <div className="flex items-center gap-1.5 text-xs font-semibold text-muted-foreground ml-1">
            <span className="hidden sm:inline">{isOpen ? 'Gizle' : 'Göster'}</span>
            <ChevronDown className={cn('w-4 h-4 transition-transform duration-200', isOpen ? 'rotate-180' : '')} />
          </div>
        </div>
      </button>

      {isOpen && (
        <div className="border-t border-border/70 p-4 sm:p-5 space-y-5 bg-background/50">
          {/* ───────────────────────────────────────────────────────────────── */}
          {/* 3 ANA BAŞLIK KARTLARI (MEKANİK / ELEKTRİK / YANGIN GÜVENLİĞİ)     */}
          {/* ───────────────────────────────────────────────────────────────── */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5">
            {moduleStats.map((mod) => {
              const Icon = mod.icon;
              const isSelected = selectedModule === mod.key;
              return (
                <button
                  key={mod.key}
                  type="button"
                  onClick={() => {
                    setSelectedModule(isSelected ? 'ALL' : mod.key);
                    setCategoryFilter('ALL');
                  }}
                  className={cn(
                    'text-left p-4 rounded-xl border bg-card transition-all cursor-pointer hover:shadow-sm',
                    isSelected ? mod.ringActive : 'border-border/80'
                  )}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2.5">
                      <div className={cn('w-9 h-9 rounded-lg border flex items-center justify-center', mod.bgSoft, mod.accent)}>
                        <Icon className="w-4 h-4" />
                      </div>
                      <div>
                        <div className="text-sm font-bold text-foreground">{mod.label}</div>
                        <div className="text-[11px] text-muted-foreground">
                          {mod.facilityCount} tesis • {mod.total} rapor
                        </div>
                      </div>
                    </div>
                    <div className="text-right">
                      <div className="text-lg font-extrabold tabular-nums text-foreground">%{mod.rate}</div>
                      <div className="text-[10px] text-muted-foreground">Uygunluk</div>
                    </div>
                  </div>

                  {/* İlerleme Çubuğu */}
                  <div className="mt-3 h-2 w-full rounded-full bg-muted overflow-hidden flex">
                    {mod.total > 0 && (
                      <>
                        <div
                          className="h-full bg-emerald-500 transition-all"
                          style={{ width: `${(mod.compliant / mod.total) * 100}%` }}
                        />
                        <div
                          className="h-full bg-red-500 transition-all"
                          style={{ width: `${(mod.nonCompliant / mod.total) * 100}%` }}
                        />
                      </>
                    )}
                  </div>

                  <div className="mt-2.5 flex items-center justify-between text-xs font-semibold">
                    <span className="text-emerald-600 dark:text-emerald-400">
                      Uygun: {mod.compliant}
                    </span>
                    <span className="text-red-600 dark:text-red-400">
                      Uygun Değil: {mod.nonCompliant}
                    </span>
                  </div>
                </button>
              );
            })}
          </div>

          {/* ───────────────────────────────────────────────────────────────── */}
          {/* GRAFİKLER (ANA MODÜLLER + RAPOR KATEGORİLERİ)                     */}
          {/* ───────────────────────────────────────────────────────────────── */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {/* Sol Grafik: 3 Ana Başlık Uygun / Uygun Değil */}
            <div className="border border-border/70 rounded-xl p-4 bg-card">
              <div className="flex items-center gap-2 text-xs font-bold text-foreground mb-3">
                <BarChart3 className="w-4 h-4 text-primary" />
                <span>Ana Başlıklara Göre Uygun / Uygun Değil Dağılımı</span>
              </div>
              <div className="h-56 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={moduleChartData} margin={{ top: 8, right: 12, left: -16, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" opacity={0.25} />
                    <XAxis dataKey="name" tick={{ fontSize: 11 }} />
                    <YAxis allowDecimals={false} tick={{ fontSize: 11 }} />
                    <Tooltip
                      contentStyle={{ fontSize: '12px', borderRadius: '8px' }}
                    />
                    <Legend wrapperStyle={{ fontSize: '11px' }} />
                    <Bar dataKey="Uygun" fill="#16a34a" radius={[4, 4, 0, 0]} />
                    <Bar dataKey="Uygun Değil" fill="#dc2626" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>

            {/* Sağ Grafik: Rapor Türlerine Göre Dağılım */}
            <div className="border border-border/70 rounded-xl p-4 bg-card">
              <div className="flex items-center gap-2 text-xs font-bold text-foreground mb-3">
                <Layers className="w-4 h-4 text-primary" />
                <span>Rapor Kategorilerine Göre Durum (İlk 8 Kategori)</span>
              </div>
              <div className="h-56 w-full">
                {categoryChartData.length === 0 ? (
                  <div className="h-full flex items-center justify-center text-xs text-muted-foreground">
                    Seçili filtrede veri bulunamadı.
                  </div>
                ) : (
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart
                      data={categoryChartData}
                      layout="vertical"
                      margin={{ top: 4, right: 16, left: 10, bottom: 0 }}
                    >
                      <CartesianGrid strokeDasharray="3 3" opacity={0.25} />
                      <XAxis type="number" allowDecimals={false} tick={{ fontSize: 11 }} />
                      <YAxis
                        type="category"
                        dataKey="name"
                        width={140}
                        tick={{ fontSize: 10 }}
                        tickFormatter={(val: string) => (val.length > 22 ? `${val.slice(0, 21)}…` : val)}
                      />
                      <Tooltip contentStyle={{ fontSize: '12px', borderRadius: '8px' }} />
                      <Legend wrapperStyle={{ fontSize: '11px' }} />
                      <Bar dataKey="Uygun" stackId="a" fill="#16a34a" />
                      <Bar dataKey="Uygun Değil" stackId="a" fill="#dc2626" radius={[0, 4, 4, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                )}
              </div>
            </div>
          </div>

          {/* ───────────────────────────────────────────────────────────────── */}
          {/* FİLTRE VE GÖRÜNÜM ÇUBUĞU                                          */}
          {/* ───────────────────────────────────────────────────────────────── */}
          <div className="flex flex-wrap items-center justify-between gap-2.5 p-3 rounded-xl bg-muted/40 border border-border/60">
            <div className="flex flex-wrap items-center gap-2">
              <div className="flex items-center gap-1 text-xs font-semibold text-muted-foreground mr-1">
                <Filter className="w-3.5 h-3.5" />
                <span>Filtre:</span>
              </div>

              {/* Modül Filtresi */}
              <div className="flex items-center gap-1 bg-background border rounded-lg p-0.5">
                {(['ALL', 'MEKANIK', 'ELEKTRIK', 'YANGIN'] as const).map((key) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => {
                      setSelectedModule(key);
                      setCategoryFilter('ALL');
                    }}
                    className={cn(
                      'px-2.5 py-1 rounded-md text-xs font-semibold transition-colors cursor-pointer',
                      selectedModule === key
                        ? 'bg-primary text-primary-foreground'
                        : 'text-muted-foreground hover:text-foreground'
                    )}
                  >
                    {key === 'ALL'
                      ? 'Tüm Modüller'
                      : key === 'MEKANIK'
                      ? 'Mekanik'
                      : key === 'ELEKTRIK'
                      ? 'Elektrik'
                      : 'Yangın Güvenliği'}
                  </button>
                ))}
              </div>

              {/* Durum Filtresi */}
              <div className="flex items-center gap-1 bg-background border rounded-lg p-0.5">
                {(['ALL', 'Uygun', 'Uygun Değil'] as const).map((st) => (
                  <button
                    key={st}
                    type="button"
                    onClick={() => setResultFilter(st)}
                    className={cn(
                      'px-2.5 py-1 rounded-md text-xs font-semibold transition-colors cursor-pointer',
                      resultFilter === st
                        ? st === 'Uygun Değil'
                          ? 'bg-red-600 text-white'
                          : st === 'Uygun'
                          ? 'bg-emerald-600 text-white'
                          : 'bg-slate-800 text-white dark:bg-slate-200 dark:text-slate-900'
                        : 'text-muted-foreground hover:text-foreground'
                    )}
                  >
                    {st === 'ALL' ? 'Tüm Sonuçlar' : st}
                  </button>
                ))}
              </div>

              {/* Rapor Kategorisi Seçimi */}
              <select
                value={categoryFilter}
                onChange={(e) => setCategoryFilter(e.target.value)}
                className="h-8 px-2.5 rounded-lg border border-border bg-background text-xs font-semibold outline-none"
              >
                <option value="ALL">Tüm Rapor Kategorileri ({availableCategories.length})</option>
                {availableCategories.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>
            </div>

            {/* Görünüm Değiştirici */}
            <div className="flex items-center gap-1 bg-background border rounded-lg p-0.5">
              <button
                type="button"
                onClick={() => setViewMode('BY_MODULE')}
                className={cn(
                  'px-2.5 py-1 rounded-md text-xs font-semibold cursor-pointer',
                  viewMode === 'BY_MODULE' ? 'bg-primary text-primary-foreground' : 'text-muted-foreground'
                )}
              >
                Modül &amp; Rapor Kırılımı
              </button>
              <button
                type="button"
                onClick={() => setViewMode('BY_FACILITY')}
                className={cn(
                  'px-2.5 py-1 rounded-md text-xs font-semibold cursor-pointer',
                  viewMode === 'BY_FACILITY' ? 'bg-primary text-primary-foreground' : 'text-muted-foreground'
                )}
              >
                Tesis Kırılımı
              </button>
            </div>
          </div>

          {/* ───────────────────────────────────────────────────────────────── */}
          {/* ALT KIRILIMLAR (KAPANIP AÇILABİLİR LİSTE)                         */}
          {/* ───────────────────────────────────────────────────────────────── */}
          {filteredItems.length === 0 ? (
            <div className="py-10 text-center text-xs text-muted-foreground border border-dashed rounded-xl">
              Seçili filtrelere uygun periyodik kontrol kaydı bulunamadı.
            </div>
          ) : viewMode === 'BY_MODULE' ? (
            <div className="space-y-3">
              {groupedByModule.map((mod) => {
                if (mod.total === 0) return null;
                const Icon = mod.icon;
                const isModOpen = !!expandedModules[mod.key];
                return (
                  <div key={mod.key} className="border border-border/80 rounded-xl bg-card overflow-hidden">
                    <button
                      type="button"
                      onClick={() =>
                        setExpandedModules((prev) => ({ ...prev, [mod.key]: !prev[mod.key] }))
                      }
                      className="w-full px-4 py-3 flex flex-wrap items-center justify-between gap-2 hover:bg-muted/30 cursor-pointer text-left"
                    >
                      <div className="flex items-center gap-2.5">
                        {isModOpen ? (
                          <ChevronDown className="w-4 h-4 text-muted-foreground" />
                        ) : (
                          <ChevronRight className="w-4 h-4 text-muted-foreground" />
                        )}
                        <Icon className={cn('w-4 h-4', mod.accent)} />
                        <span className="text-sm font-bold text-foreground">{mod.label}</span>
                        <span className="text-xs text-muted-foreground">
                          ({mod.facilityCount} tesis • {mod.categories.length} rapor kategorisi)
                        </span>
                      </div>
                      <div className="flex items-center gap-2 text-xs font-bold">
                        <Badge variant="secondary">{mod.total} Rapor</Badge>
                        <Badge className="bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30">
                          {mod.compliant} Uygun
                        </Badge>
                        <Badge className="bg-red-500/15 text-red-700 dark:text-red-300 border border-red-500/30">
                          {mod.nonCompliant} Uygun Değil
                        </Badge>
                      </div>
                    </button>

                    {isModOpen && (
                      <div className="border-t border-border/60 divide-y divide-border/50">
                        {mod.categories.map((cat) => {
                          const catKey = `${mod.key}::${cat.category}`;
                          const isCatOpen = !!expandedCategories[catKey];
                          return (
                            <div key={catKey}>
                              <button
                                type="button"
                                onClick={() =>
                                  setExpandedCategories((prev) => ({
                                    ...prev,
                                    [catKey]: !prev[catKey],
                                  }))
                                }
                                className="w-full px-6 py-2.5 flex flex-wrap items-center justify-between gap-2 hover:bg-muted/20 cursor-pointer text-left"
                              >
                                <div className="flex items-center gap-2">
                                  {isCatOpen ? (
                                    <ChevronDown className="w-3.5 h-3.5 text-muted-foreground" />
                                  ) : (
                                    <ChevronRight className="w-3.5 h-3.5 text-muted-foreground" />
                                  )}
                                  <span className="text-xs sm:text-sm font-semibold text-foreground">
                                    {cat.category}
                                  </span>
                                  <span className="text-[11px] text-muted-foreground">
                                    ({cat.facilityCount} tesis • {cat.items.length} kayıt)
                                  </span>
                                </div>
                                <div className="flex items-center gap-1.5 text-[11px] font-semibold">
                                  {cat.openFindings > 0 && (
                                    <Badge variant="outline" className="border-amber-500/40 text-amber-700 dark:text-amber-300">
                                      {cat.openFindings} Açık Bulgu
                                    </Badge>
                                  )}
                                  <Badge variant="outline" className="border-emerald-500/40 text-emerald-700 dark:text-emerald-300">
                                    Uygun: {cat.compliant}
                                  </Badge>
                                  <Badge variant="outline" className="border-red-500/40 text-red-700 dark:text-red-300">
                                    Uygun Değil: {cat.nonCompliant}
                                  </Badge>
                                </div>
                              </button>

                              {isCatOpen && (
                                <div className="bg-muted/15 px-8 py-2.5 space-y-1.5 border-t border-border/40">
                                  {cat.items.map((item) => (
                                    <div
                                      key={item.id}
                                      className="flex flex-wrap items-center justify-between gap-2 py-1.5 px-3 rounded-lg bg-background border border-border/60 text-xs"
                                    >
                                      <div className="flex flex-wrap items-center gap-2 min-w-0">
                                        <span className="font-bold text-foreground">
                                          {item.facilityName}
                                        </span>
                                        <span className="text-muted-foreground">•</span>
                                        <span className="text-muted-foreground truncate max-w-[280px]" title={item.equipmentName}>
                                          {item.equipmentName}
                                        </span>
                                        {item.reportNo && (
                                          <span className="font-mono text-[11px] text-muted-foreground">
                                            ({item.reportNo})
                                          </span>
                                        )}
                                      </div>

                                      <div className="flex items-center gap-2">
                                        {(item.openFindingsCount || 0) > 0 && (
                                          <span className="text-[11px] font-semibold text-amber-600 dark:text-amber-400">
                                            {item.openFindingsCount} açık bulgu
                                          </span>
                                        )}
                                        <Badge
                                          className={cn(
                                            'text-[11px] font-bold',
                                            item.result === 'Uygun Değil'
                                              ? 'bg-red-500/15 text-red-700 dark:text-red-300 border border-red-500/30'
                                              : 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30'
                                          )}
                                        >
                                          {item.result}
                                        </Badge>
                                        {onSelectSheetAndFacility && (
                                          <Button
                                            type="button"
                                            variant="ghost"
                                            size="sm"
                                            onClick={() => onSelectSheetAndFacility(item.sheetType, item.facilityId)}
                                            className="h-6 px-2 text-[11px]"
                                            title="Bu tesis ve sekmedeki bulguları altta filtrele"
                                          >
                                            <ExternalLink className="w-3 h-3" />
                                          </Button>
                                        )}
                                      </div>
                                    </div>
                                  ))}
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="space-y-2.5">
              {groupedByFacility.map((fac) => {
                const isFacOpen = !!expandedFacilities[fac.facilityId];
                const total = fac.items.length;
                const rate = total > 0 ? Math.round((fac.compliant / total) * 100) : 0;
                return (
                  <div key={fac.facilityId} className="border border-border/80 rounded-xl bg-card overflow-hidden">
                    <button
                      type="button"
                      onClick={() =>
                        setExpandedFacilities((prev) => ({
                          ...prev,
                          [fac.facilityId]: !prev[fac.facilityId],
                        }))
                      }
                      className="w-full px-4 py-3 flex flex-wrap items-center justify-between gap-2 hover:bg-muted/30 cursor-pointer text-left"
                    >
                      <div className="flex items-center gap-2.5">
                        {isFacOpen ? (
                          <ChevronDown className="w-4 h-4 text-muted-foreground" />
                        ) : (
                          <ChevronRight className="w-4 h-4 text-muted-foreground" />
                        )}
                        <Building2 className="w-4 h-4 text-primary" />
                        <span className="text-sm font-bold text-foreground">{fac.facilityName}</span>
                        <span className="text-xs text-muted-foreground">
                          ({total} PK • %{rate} Uygun)
                        </span>
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-semibold">
                        <Badge variant="outline">
                          Mekanik: {fac.byModule.MEKANIK.ok}/{fac.byModule.MEKANIK.ok + fac.byModule.MEKANIK.nok}
                        </Badge>
                        <Badge variant="outline">
                          Elektrik: {fac.byModule.ELEKTRIK.ok}/{fac.byModule.ELEKTRIK.ok + fac.byModule.ELEKTRIK.nok}
                        </Badge>
                        <Badge variant="outline">
                          Yangın: {fac.byModule.YANGIN.ok}/{fac.byModule.YANGIN.ok + fac.byModule.YANGIN.nok}
                        </Badge>
                        <Badge className="bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30">
                          {fac.compliant} Uygun
                        </Badge>
                        <Badge className="bg-red-500/15 text-red-700 dark:text-red-300 border border-red-500/30">
                          {fac.nonCompliant} Uygun Değil
                        </Badge>
                      </div>
                    </button>

                    {isFacOpen && (
                      <div className="border-t border-border/60 bg-muted/15 px-6 py-2.5 space-y-1.5">
                        {fac.items.map((item) => (
                          <div
                            key={item.id}
                            className="flex flex-wrap items-center justify-between gap-2 py-1.5 px-3 rounded-lg bg-background border border-border/60 text-xs"
                          >
                            <div className="flex flex-wrap items-center gap-2">
                              <Badge variant="secondary" className="text-[10px]">
                                {item.moduleGroup === 'MEKANIK'
                                  ? 'Mekanik'
                                  : item.moduleGroup === 'ELEKTRIK'
                                  ? 'Elektrik'
                                  : 'Yangın'}
                              </Badge>
                              <span className="font-semibold text-foreground">{item.reportCategory}</span>
                              <span className="text-muted-foreground">• {item.equipmentName}</span>
                              {item.reportNo && (
                                <span className="font-mono text-[11px] text-muted-foreground">
                                  ({item.reportNo})
                                </span>
                              )}
                            </div>
                            <div className="flex items-center gap-2">
                              {(item.openFindingsCount || 0) > 0 && (
                                <span className="text-[11px] font-semibold text-amber-600 dark:text-amber-400">
                                  {item.openFindingsCount} açık bulgu
                                </span>
                              )}
                              <Badge
                                className={cn(
                                  'text-[11px] font-bold',
                                  item.result === 'Uygun Değil'
                                    ? 'bg-red-500/15 text-red-700 dark:text-red-300 border border-red-500/30'
                                    : 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30'
                                )}
                              >
                                {item.result}
                              </Badge>
                              {onSelectSheetAndFacility && (
                                <Button
                                  type="button"
                                  variant="ghost"
                                  size="sm"
                                  onClick={() => onSelectSheetAndFacility(item.sheetType, item.facilityId)}
                                  className="h-6 px-2 text-[11px]"
                                  title="Bu tesis ve sekmedeki bulguları altta filtrele"
                                >
                                  <ExternalLink className="w-3 h-3" />
                                </Button>
                              )}
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
