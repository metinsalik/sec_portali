import React, { useMemo, useState } from 'react';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { 
  PieChart, Pie, Cell, ResponsiveContainer, Tooltip,
  BarChart, Bar, XAxis, YAxis, CartesianGrid, Legend as RechartsLegend
} from 'recharts';
import { differenceInDays, addYears } from 'date-fns';
import { CheckCircle2, AlertCircle, ChevronDown, ChevronUp, FileText, ExternalLink } from 'lucide-react';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { elevatorService } from '@/services/elevator.service';
import { toast } from 'sonner';

const BASE_URL = import.meta.env.VITE_API_URL?.replace('/api', '') || '';

interface ElevatorDashboardProps {
  elevators: any[];
  onFilterChange: (type: string, value: string | undefined) => void;
  onClearFilters: () => void;
  onRefresh?: () => void;
  activeFilters: { brand?: string; maintenanceCompany?: string; label?: string; type?: string; inspectionStatus?: string; isOverdue?: string };
}

// Generate unique colors for dynamic data
const generateColors = (count: number) => {
  const colors = ['#3b82f6', '#10b981', '#f59e0b', '#ef4444', '#8b5cf6', '#ec4899', '#06b6d4', '#84cc16'];
  return Array.from({ length: count }).map((_, i) => colors[i % colors.length]);
};

const CustomLegend = ({ data, activeFilter, onFilterChange, type, colors }: any) => {
  const total = data.reduce((sum: number, item: any) => sum + item.value, 0);
  
  return (
    <div className="w-1/2 flex flex-col justify-center space-y-2 pl-4 text-sm overflow-y-auto max-h-[200px]">
      {data.map((entry: any, index: number) => {
        const isActive = activeFilter === (entry.filterValue || entry.name);
        const color = entry.color || colors[index];
        const percentage = total > 0 ? ((entry.value / total) * 100).toFixed(1) : '0.0';
        return (
          <div 
            key={index} 
            className={`flex items-center justify-between cursor-pointer p-1 rounded hover:bg-gray-100 ${isActive ? 'bg-gray-100 font-medium' : ''}`}
            onClick={() => {
              let value = entry.filterValue || entry.name;
              onFilterChange(type, isActive ? undefined : value);
            }}
          >
            <div className="flex items-center gap-2 overflow-hidden">
              <div className="w-3 h-3 rounded-full flex-shrink-0" style={{ backgroundColor: color }}></div>
              <span className="truncate" title={entry.name}>{entry.name}</span>
            </div>
            <div className="flex gap-2 text-gray-600 flex-shrink-0">
              <span className="font-semibold">{entry.value}</span>
              <span className="text-xs w-10 text-right">· {percentage}%</span>
            </div>
          </div>
        );
      })}
    </div>
  );
};

export default function ElevatorDashboard({ elevators, onFilterChange, onClearFilters, onRefresh, activeFilters }: ElevatorDashboardProps) {
  const [selectedBlueCat, setSelectedBlueCat] = useState<string>('ALL');
  const [selectedBlueFacility, setSelectedBlueFacility] = useState<string>('ALL');
  const [blueDefStatusFilter, setBlueDefStatusFilter] = useState<'ALL' | 'Açık' | 'Giderildi'>('Açık');
  const [isBlueSectionOpen, setIsBlueSectionOpen] = useState<boolean>(true);
  const [updatingDefId, setUpdatingDefId] = useState<string | null>(null);
  const [pdfReportUrl, setPdfReportUrl] = useState<string | null>(null);
  const metrics = useMemo(() => {
    let green = 0, blue = 0, yellow = 0, red = 0, unknown = 0;
    let overdue = 0, in0to30 = 0, in31to90 = 0, noDate = 0;
    
    const facilityRiskMap: Record<string, { name: string, red: number, blue: number }> = {};
    const brandMap: Record<string, number> = {};
    const maintMap: Record<string, number> = {};
    const typeMap: Record<string, number> = {};

    elevators.forEach(e => {
      const label = e.label?.toLowerCase() || '';
      if (label.includes('yeşil')) green++;
      else if (label.includes('mavi')) blue++;
      else if (label.includes('sarı')) yellow++;
      else if (label.includes('kırmızı')) red++;
      else unknown++;

      const fName = e.facility?.name || 'Bilinmeyen Tesis';
      if (!facilityRiskMap[fName]) {
        facilityRiskMap[fName] = { name: fName, red: 0, blue: 0 };
      }
      if (label.includes('kırmızı')) facilityRiskMap[fName].red++;
      else if (label.includes('mavi')) facilityRiskMap[fName].blue++;

      const brand = e.brand || 'Bilinmeyen Marka';
      brandMap[brand] = (brandMap[brand] || 0) + 1;

      const maint = e.maintenanceCompany || 'Bilinmeyen Firma';
      maintMap[maint] = (maintMap[maint] || 0) + 1;

      const stat = e.type || 'Belirtilmedi';
      if (stat === '-' || stat === 'Belirtilmedi') {
        typeMap['Belirtilmedi'] = (typeMap['Belirtilmedi'] || 0) + 1;
      } else {
        const splitTypes = stat.split(',').map((s: string) => s.trim()).filter(Boolean);
        if (splitTypes.length === 0) {
          typeMap['Belirtilmedi'] = (typeMap['Belirtilmedi'] || 0) + 1;
        } else {
          splitTypes.forEach((tName: string) => {
            typeMap[tName] = (typeMap[tName] || 0) + 1;
          });
        }
      }

      if (!e.nextInspectionDate) {
        noDate++;
      } else {
        const nextDate = new Date(e.nextInspectionDate);
        const diffDays = differenceInDays(nextDate, new Date());
        
        if (diffDays < 0) overdue++;
        else if (diffDays <= 30) in0to30++;
        else if (diffDays <= 90) in31to90++;
      }
    });

    const facilityRiskData = Object.values(facilityRiskMap)
      .sort((a, b) => (b.red + b.blue) - (a.red + a.blue))
      .slice(0, 10);

    const brands = Object.entries(brandMap).map(([name, value]) => ({ name, value })).sort((a, b) => b.value - a.value);
    const maints = Object.entries(maintMap).map(([name, value]) => ({ name, value })).sort((a, b) => b.value - a.value);
    const types = Object.entries(typeMap).map(([name, value]) => ({ name, value })).sort((a, b) => b.value - a.value);

    return {
      total: elevators.length,
      facilitiesCount: new Set(elevators.map(e => e.facilityId)).size,
      labels: [
        { name: 'Yeşil', value: green, color: '#22c55e', filterValue: 'Yeşil' },
        { name: 'Mavi', value: blue, color: '#3b82f6', filterValue: 'Mavi' },
        { name: 'Sarı', value: yellow, color: '#eab308', filterValue: 'Sarı' },
        { name: 'Kırmızı', value: red, color: '#ef4444', filterValue: 'Kırmızı' },
        { name: 'Belirsiz', value: unknown, color: '#cbd5e1', filterValue: '' }
      ].filter(l => l.value > 0),
      labelStats: { green, blue, yellow, red, unknown },
      statusData: [
        { id: 'overdue', name: 'Süresi geçmiş', count: overdue, fill: '#f97316' },
        { id: '0-30', name: '0-30 gün', count: in0to30, fill: '#3b82f6' },
        { id: '31-90', name: '31-90 gün', count: in31to90, fill: '#14b8a6' },
        { id: 'missing', name: 'Tarih yok', count: noDate, fill: '#94a3b8' },
      ],
      facilityRiskData,
      brands,
      maints,
      types,
      overdueCount: overdue
    };
  }, [elevators]);

  const isBlueLabel = (lbl?: string | null) =>
    (lbl || '')
      .replace(/İ/g, 'i')
      .replace(/I/g, 'i')
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .includes('mavi');

  const blueDeficiencySummary = useMemo(() => {
    const blueElevators = elevators.filter(e => isBlueLabel(e.label));
    const allItems: Array<{
      id: string;
      elevatorId: string;
      facilityName: string;
      reportUrl: string | null;
      categoryName: string;
      categoryColor: string;
      code: string | null;
      description: string;
      status: string;
    }> = [];

    const catMap: Record<string, { name: string; color: string; open: number; resolved: number; total: number }> = {};
    const blueCountByFacility: Record<string, number> = {};

    blueElevators.forEach(el => {
      const fName = el.facility?.name || '-';
      blueCountByFacility[fName] = (blueCountByFacility[fName] || 0) + 1;
      const defs = el.deficiencies || [];
      defs.forEach((d: any) => {
        const catName = d.category?.name || d.categoryName || 'Genel / Diğer';
        const catColor = d.category?.color || '#3b82f6';
        const isResolved = d.status === 'Giderildi';

        if (!catMap[catName]) {
          catMap[catName] = { name: catName, color: catColor, open: 0, resolved: 0, total: 0 };
        }
        catMap[catName].total++;
        if (isResolved) catMap[catName].resolved++;
        else catMap[catName].open++;

        allItems.push({
          id: d.id,
          elevatorId: el.id,
          facilityName: fName,
          reportUrl: el.reportUrl || null,
          categoryName: catName,
          categoryColor: catColor,
          code: d.code || null,
          description: d.description || '',
          status: d.status || 'Açık',
        });
      });
    });

    const categories = Object.values(catMap).sort((a, b) => b.open - a.open || b.total - a.total);
    const totalOpen = allItems.filter(i => i.status !== 'Giderildi').length;
    const totalResolved = allItems.filter(i => i.status === 'Giderildi').length;

    return {
      blueElevatorCount: blueElevators.length,
      blueCountByFacility,
      categories,
      allItems,
      totalOpen,
      totalResolved,
      totalCount: allItems.length,
    };
  }, [elevators]);

  const blueChartData = useMemo(() => {
    return blueDeficiencySummary.categories
      .map(cat => ({
        name: cat.name,
        color: cat.color,
        value:
          blueDefStatusFilter === 'Açık'
            ? cat.open
            : blueDefStatusFilter === 'Giderildi'
            ? cat.resolved
            : cat.total,
      }))
      .filter(d => d.value > 0);
  }, [blueDeficiencySummary.categories, blueDefStatusFilter]);

  const blueChartTotal = blueChartData.reduce((sum, item) => sum + item.value, 0);

  const blueFacilityBreakdown = useMemo(() => {
    const map: Record<string, { name: string; blueElevators: number; open: number; resolved: number; total: number }> = {};

    if (selectedBlueCat === 'ALL') {
      Object.entries(blueDeficiencySummary.blueCountByFacility).forEach(([fName, cnt]) => {
        map[fName] = { name: fName, blueElevators: cnt, open: 0, resolved: 0, total: 0 };
      });
    }

    blueDeficiencySummary.allItems.forEach(item => {
      if (selectedBlueCat !== 'ALL' && item.categoryName !== selectedBlueCat) return;
      if (!map[item.facilityName]) {
        map[item.facilityName] = {
          name: item.facilityName,
          blueElevators: blueDeficiencySummary.blueCountByFacility[item.facilityName] || 0,
          open: 0,
          resolved: 0,
          total: 0,
        };
      }
      map[item.facilityName].total++;
      if (item.status === 'Giderildi') map[item.facilityName].resolved++;
      else map[item.facilityName].open++;
    });

    return Object.values(map)
      .filter(f => {
        if (selectedBlueCat === 'ALL') return true;
        if (blueDefStatusFilter === 'Açık') return f.open > 0;
        if (blueDefStatusFilter === 'Giderildi') return f.resolved > 0;
        return f.total > 0;
      })
      .sort((a, b) => b.open - a.open || b.blueElevators - a.blueElevators);
  }, [blueDeficiencySummary.allItems, blueDeficiencySummary.blueCountByFacility, selectedBlueCat, blueDefStatusFilter]);

  const filteredBlueItems = useMemo(() => {
    return blueDeficiencySummary.allItems.filter(item => {
      if (selectedBlueCat !== 'ALL' && item.categoryName !== selectedBlueCat) return false;
      if (selectedBlueFacility !== 'ALL' && item.facilityName !== selectedBlueFacility) return false;
      if (blueDefStatusFilter === 'Açık' && item.status === 'Giderildi') return false;
      if (blueDefStatusFilter === 'Giderildi' && item.status !== 'Giderildi') return false;
      return true;
    });
  }, [blueDeficiencySummary.allItems, selectedBlueCat, selectedBlueFacility, blueDefStatusFilter]);

  const handleQuickToggleDeficiency = async (item: { id: string; status: string }) => {
    const nextStatus = item.status === 'Giderildi' ? 'Açık' : 'Giderildi';
    setUpdatingDefId(item.id);
    try {
      await elevatorService.updateDeficiency(item.id, { status: nextStatus });
      toast.success(nextStatus === 'Giderildi' ? 'Uygunsuzluk giderildi işaretlendi' : 'Uygunsuzluk tekrar açıldı');
      onRefresh?.();
    } catch (err: any) {
      toast.error(err.message || 'Durum güncellenemedi');
    } finally {
      setUpdatingDefId(null);
    }
  };

  const brandColors = generateColors(metrics.brands.length);
  const maintColors = generateColors(metrics.maints.length);
  const typeColors = generateColors(metrics.types.length);

  const CustomTooltip = ({ active, payload }: any) => {
    if (active && payload && payload.length) {
      return (
        <div className="bg-white p-2 border rounded shadow text-sm z-50 relative">
          <p className="font-semibold">{payload[0].name || payload[0].payload.name}</p>
          <p>Sayı: {payload[0].value}</p>
        </div>
      );
    }
    return null;
  };

  const handlePieClick = (type: 'brand' | 'maintenanceCompany' | 'label' | 'type', entry: any) => {
    let value = entry.filterValue !== undefined ? entry.filterValue : entry.name;
    if (activeFilters[type] === value) {
      value = undefined; 
    }
    onFilterChange(type, value);
  };

  const totalFiltered = metrics.labels.reduce((sum, item) => sum + item.value, 0);

  return (
    <div className="space-y-6 mb-8">
      <div className="flex justify-end">
        {(activeFilters.brand || activeFilters.maintenanceCompany || activeFilters.label || activeFilters.type || activeFilters.inspectionStatus) && (
          <Button variant="outline" size="sm" onClick={onClearFilters}>
            Filtreleri Temizle
          </Button>
        )}
      </div>
      <div className="grid grid-cols-2 md:grid-cols-6 gap-4">
        <Card className="cursor-pointer hover:bg-gray-50 transition-colors" onClick={() => onClearFilters()}><CardHeader className="pb-2"><CardTitle className="text-xs font-semibold text-gray-500 uppercase tracking-wider">Toplam Tesis</CardTitle></CardHeader><CardContent><div className="text-3xl font-bold">{metrics.facilitiesCount}</div></CardContent></Card>
        <Card className="cursor-pointer hover:bg-gray-50 transition-colors" onClick={() => onClearFilters()}><CardHeader className="pb-2"><CardTitle className="text-xs font-semibold text-gray-500 uppercase tracking-wider">Toplam Asansör</CardTitle></CardHeader><CardContent><div className="text-3xl font-bold">{metrics.total}</div></CardContent></Card>
        <Card className={`cursor-pointer transition-colors ${activeFilters.label === 'Yeşil' ? 'ring-2 ring-green-500 bg-green-50' : 'hover:bg-gray-50'}`} onClick={() => onFilterChange('label', activeFilters.label === 'Yeşil' ? undefined : 'Yeşil')}><CardHeader className="pb-2"><CardTitle className="text-xs font-semibold text-green-600 uppercase tracking-wider">Yeşil Etiket</CardTitle></CardHeader><CardContent><div className="text-3xl font-bold text-green-600">{metrics.labelStats.green}</div></CardContent></Card>
        <Card className={`cursor-pointer transition-colors ${activeFilters.label === 'Mavi' ? 'ring-2 ring-blue-500 bg-blue-50' : 'hover:bg-gray-50'}`} onClick={() => onFilterChange('label', activeFilters.label === 'Mavi' ? undefined : 'Mavi')}><CardHeader className="pb-2"><CardTitle className="text-xs font-semibold text-blue-600 uppercase tracking-wider">Mavi Etiket</CardTitle></CardHeader><CardContent><div className="text-3xl font-bold text-blue-600">{metrics.labelStats.blue}</div></CardContent></Card>
        <Card className={`cursor-pointer transition-colors ${activeFilters.label === 'Kırmızı' ? 'ring-2 ring-red-500 bg-red-50' : 'hover:bg-gray-50'}`} onClick={() => onFilterChange('label', activeFilters.label === 'Kırmızı' ? undefined : 'Kırmızı')}><CardHeader className="pb-2"><CardTitle className="text-xs font-semibold text-red-600 uppercase tracking-wider">Kırmızı Etiket</CardTitle></CardHeader><CardContent><div className="text-3xl font-bold text-red-600">{metrics.labelStats.red}</div></CardContent></Card>
        <Card className={`cursor-pointer transition-colors ${activeFilters.inspectionStatus === 'overdue' ? 'ring-2 ring-orange-500 bg-orange-50' : 'hover:bg-gray-50'}`} onClick={() => onFilterChange('inspectionStatus', activeFilters.inspectionStatus === 'overdue' ? undefined : 'overdue')}><CardHeader className="pb-2"><CardTitle className="text-xs font-semibold text-orange-600 uppercase tracking-wider">Muayenesi Geçmiş</CardTitle></CardHeader><CardContent><div className="text-3xl font-bold text-orange-600">{metrics.overdueCount}</div></CardContent></Card>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        <Card>
          <CardHeader>
            <CardTitle>Etiket Dağılımı</CardTitle>
            <CardDescription>{activeFilters.label ? `Filtre: ${activeFilters.label}` : 'Filtrelemek için dilime tıklayın'}</CardDescription>
          </CardHeader>
          <CardContent className="flex items-center h-64 p-4">
            {metrics.labels.length > 0 ? (
              <>
                <div className="w-1/2 h-full relative">
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <Pie
                        data={metrics.labels}
                        cx="50%" cy="50%" innerRadius="60%" outerRadius="90%"
                        paddingAngle={2} dataKey="value"
                        onClick={(entry) => handlePieClick('label', entry)}
                        className="cursor-pointer"
                      >
                        {metrics.labels.map((entry, index) => (
                          <Cell key={`cell-${index}`} fill={entry.color} opacity={(!activeFilters.label || activeFilters.label === entry.filterValue) ? 1 : 0.3} />
                        ))}
                      </Pie>
                      <Tooltip content={<CustomTooltip />} />
                    </PieChart>
                  </ResponsiveContainer>
                  <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none">
                    <span className="text-2xl font-bold">{totalFiltered}</span>
                    <span className="text-xs text-gray-500">asansör</span>
                  </div>
                </div>
                <CustomLegend data={metrics.labels} activeFilter={activeFilters.label} onFilterChange={onFilterChange} type="label" colors={metrics.labels.map(l => l.color)} />
              </>
            ) : (<div className="text-gray-400 mx-auto">Veri bulunamadı</div>)}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Asansör Firması</CardTitle>
            <CardDescription>{activeFilters.brand ? `Filtre: ${activeFilters.brand}` : 'Filtrelemek için dilime tıklayın'}</CardDescription>
          </CardHeader>
          <CardContent className="flex items-center h-64 p-4">
            {metrics.brands.length > 0 ? (
              <>
                <div className="w-1/2 h-full relative">
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <Pie
                        data={metrics.brands}
                        cx="50%" cy="50%" innerRadius="60%" outerRadius="90%"
                        paddingAngle={2} dataKey="value"
                        onClick={(entry) => handlePieClick('brand', entry)}
                        className="cursor-pointer"
                      >
                        {metrics.brands.map((entry, index) => (
                          <Cell key={`cell-${index}`} fill={brandColors[index]} opacity={(!activeFilters.brand || activeFilters.brand === entry.name) ? 1 : 0.3} />
                        ))}
                      </Pie>
                      <Tooltip content={<CustomTooltip />} />
                    </PieChart>
                  </ResponsiveContainer>
                  <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none">
                    <span className="text-2xl font-bold">{metrics.brands.reduce((sum, item) => sum + item.value, 0)}</span>
                    <span className="text-xs text-gray-500">asansör</span>
                  </div>
                </div>
                <CustomLegend data={metrics.brands} activeFilter={activeFilters.brand} onFilterChange={onFilterChange} type="brand" colors={brandColors} />
              </>
            ) : (<div className="text-gray-400 mx-auto">Veri bulunamadı</div>)}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Bakım Firması</CardTitle>
            <CardDescription>{activeFilters.maintenanceCompany ? `Filtre: ${activeFilters.maintenanceCompany}` : 'Filtrelemek için dilime tıklayın'}</CardDescription>
          </CardHeader>
          <CardContent className="flex items-center h-64 p-4">
            {metrics.maints.length > 0 ? (
              <>
                <div className="w-1/2 h-full relative">
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <Pie
                        data={metrics.maints}
                        cx="50%" cy="50%" innerRadius="60%" outerRadius="90%"
                        paddingAngle={2} dataKey="value"
                        onClick={(entry) => handlePieClick('maintenanceCompany', entry)}
                        className="cursor-pointer"
                      >
                        {metrics.maints.map((entry, index) => (
                          <Cell key={`cell-${index}`} fill={maintColors[index]} opacity={(!activeFilters.maintenanceCompany || activeFilters.maintenanceCompany === entry.name) ? 1 : 0.3} />
                        ))}
                      </Pie>
                      <Tooltip content={<CustomTooltip />} />
                    </PieChart>
                  </ResponsiveContainer>
                  <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none">
                    <span className="text-2xl font-bold">{metrics.maints.reduce((sum, item) => sum + item.value, 0)}</span>
                    <span className="text-xs text-gray-500">asansör</span>
                  </div>
                </div>
                <CustomLegend data={metrics.maints} activeFilter={activeFilters.maintenanceCompany} onFilterChange={onFilterChange} type="maintenanceCompany" colors={maintColors} />
              </>
            ) : (<div className="text-gray-400 mx-auto">Veri bulunamadı</div>)}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Tür Dağılımı</CardTitle>
            <CardDescription>{activeFilters.type ? `Filtre: ${activeFilters.type}` : 'Filtrelemek için dilime tıklayın'}</CardDescription>
          </CardHeader>
          <CardContent className="flex items-center h-64 p-4">
            {metrics.types.length > 0 ? (
              <>
                <div className="w-1/2 h-full relative">
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <Pie
                        data={metrics.types}
                        cx="50%" cy="50%" innerRadius="60%" outerRadius="90%"
                        paddingAngle={2} dataKey="value"
                        onClick={(entry) => handlePieClick('type', entry)}
                        className="cursor-pointer"
                      >
                        {metrics.types.map((entry, index) => (
                          <Cell key={`cell-${index}`} fill={typeColors[index]} opacity={(!activeFilters.type || activeFilters.type === entry.name) ? 1 : 0.3} />
                        ))}
                      </Pie>
                      <Tooltip content={<CustomTooltip />} />
                    </PieChart>
                  </ResponsiveContainer>
                  <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none">
                    <span className="text-2xl font-bold">{metrics.types.reduce((sum, item) => sum + item.value, 0)}</span>
                    <span className="text-xs text-gray-500">asansör</span>
                  </div>
                </div>
                <CustomLegend data={metrics.types} activeFilter={activeFilters.type} onFilterChange={onFilterChange} type="type" colors={typeColors} />
              </>
            ) : (<div className="text-gray-400 mx-auto">Veri bulunamadı</div>)}
          </CardContent>
        </Card>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <Card className="flex flex-col h-[380px]">
          <CardHeader className="pb-4">
            <CardTitle>Muayene Durumu</CardTitle>
            <CardDescription>Asansörlerin periyodik kontrol takvimi</CardDescription>
          </CardHeader>
          <CardContent className="flex-1 flex flex-col justify-center">
            <div className="grid grid-cols-2 gap-4 h-full">
              {metrics.statusData.map((stat, i) => (
                <div 
                  key={i} 
                  className={`rounded-xl p-4 flex flex-col justify-between border cursor-pointer transition-all duration-200 ${activeFilters.inspectionStatus === stat.id ? 'ring-2 shadow-md' : 'hover:bg-gray-50'}`} 
                  style={{ 
                    backgroundColor: activeFilters.inspectionStatus === stat.id ? `${stat.fill}20` : `${stat.fill}10`, 
                    borderColor: activeFilters.inspectionStatus === stat.id ? stat.fill : `${stat.fill}30` 
                  }}
                  onClick={() => onFilterChange('inspectionStatus', activeFilters.inspectionStatus === stat.id ? undefined : stat.id)}
                >
                  <div className="text-sm font-medium" style={{ color: stat.fill }}>{stat.name}</div>
                  <div className="text-4xl font-bold mt-2 text-gray-800">{stat.count}</div>
                  <div className="text-xs text-gray-500 mt-2">Toplamın %{metrics.total > 0 ? ((stat.count / metrics.total) * 100).toFixed(1) : 0}'i</div>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>
        
        <Card className="flex flex-col h-[380px]">
          <CardHeader className="pb-4">
            <CardTitle>Etiket Riski Yüksek Tesisler</CardTitle>
            <CardDescription>Kırmızı ve Mavi etiketli asansör yoğunluğu</CardDescription>
          </CardHeader>
          <CardContent className="flex-1 overflow-y-auto pr-2 custom-scrollbar">
            {metrics.facilityRiskData.length > 0 ? (
              <div className="space-y-5">
                {metrics.facilityRiskData.map((facility, i) => {
                  const totalRedBlue = facility.red + facility.blue;
                  const redPercent = totalRedBlue > 0 ? (facility.red / totalRedBlue) * 100 : 0;
                  const bluePercent = totalRedBlue > 0 ? (facility.blue / totalRedBlue) * 100 : 0;
                  
                  return (
                    <div key={i} className="space-y-2">
                      <div className="flex justify-between items-end text-sm">
                        <span className="font-semibold text-gray-700 truncate mr-4">{facility.name}</span>
                        <div className="flex gap-3 text-xs font-medium shrink-0">
                          <span className="text-red-500">{facility.red} Kırmızı</span>
                          <span className="text-blue-500">{facility.blue} Mavi</span>
                        </div>
                      </div>
                      <div className="h-2.5 w-full bg-gray-100 rounded-full overflow-hidden flex">
                        {facility.red > 0 && <div className="h-full bg-red-500 transition-all duration-500" style={{ width: `${redPercent}%` }}></div>}
                        {facility.blue > 0 && <div className="h-full bg-blue-500 transition-all duration-500" style={{ width: `${bluePercent}%` }}></div>}
                      </div>
                    </div>
                  );
                })}
              </div>
            ) : (
              <div className="flex h-full items-center justify-center text-gray-400">Veri bulunamadı</div>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Mavi Etiketli Asansörler — Kategori Bazlı Uygunsuzluk Özeti & Hızlı Liste */}
      {blueDeficiencySummary.blueElevatorCount > 0 && (
        <Card className="border-blue-200/80 dark:border-blue-900/50 overflow-hidden">
          <CardHeader className="pb-3 bg-blue-50/40 dark:bg-blue-950/20 border-b border-blue-100 dark:border-blue-900/40">
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
              <div
                className="flex items-center gap-2.5 cursor-pointer select-none"
                onClick={() => setIsBlueSectionOpen(prev => !prev)}
              >
                <div className="w-8 h-8 rounded-lg bg-blue-600/10 text-blue-600 flex items-center justify-center shrink-0">
                  <AlertCircle className="w-4 h-4" />
                </div>
                <div>
                  <CardTitle className="text-base flex items-center gap-2 flex-wrap">
                    Mavi Etiketli Asansörler — Uygunsuzluk Kategorileri ve Listesi
                    <Badge className="bg-blue-600 text-white text-xs tabular-nums">
                      {blueDeficiencySummary.blueElevatorCount} Mavi Asansör
                    </Badge>
                    <Badge variant="outline" className="text-xs tabular-nums border-amber-300 text-amber-700 bg-amber-50">
                      {blueDeficiencySummary.totalOpen} Açık
                    </Badge>
                    <Badge variant="outline" className="text-xs tabular-nums border-emerald-300 text-emerald-700 bg-emerald-50">
                      {blueDeficiencySummary.totalResolved} Giderildi
                    </Badge>
                  </CardTitle>
                  <CardDescription className="text-xs mt-0.5">
                    Kategoriye tıklayarak uygunsuzlukları filtreleyin ve doğrudan buradan giderildi olarak işaretleyin
                  </CardDescription>
                </div>
              </div>

              <div className="flex items-center gap-2 flex-wrap">
                <div className="inline-flex rounded-lg border bg-background p-0.5 text-xs">
                  <button
                    type="button"
                    onClick={() => setBlueDefStatusFilter('Açık')}
                    className={`px-2.5 py-1 rounded-md font-medium transition-colors cursor-pointer ${
                      blueDefStatusFilter === 'Açık' ? 'bg-amber-500 text-white' : 'text-muted-foreground hover:text-foreground'
                    }`}
                  >
                    Açık ({blueDeficiencySummary.totalOpen})
                  </button>
                  <button
                    type="button"
                    onClick={() => setBlueDefStatusFilter('Giderildi')}
                    className={`px-2.5 py-1 rounded-md font-medium transition-colors cursor-pointer ${
                      blueDefStatusFilter === 'Giderildi' ? 'bg-emerald-600 text-white' : 'text-muted-foreground hover:text-foreground'
                    }`}
                  >
                    Giderildi ({blueDeficiencySummary.totalResolved})
                  </button>
                  <button
                    type="button"
                    onClick={() => setBlueDefStatusFilter('ALL')}
                    className={`px-2.5 py-1 rounded-md font-medium transition-colors cursor-pointer ${
                      blueDefStatusFilter === 'ALL' ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:text-foreground'
                    }`}
                  >
                    Tümü ({blueDeficiencySummary.totalCount})
                  </button>
                </div>

                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => setIsBlueSectionOpen(prev => !prev)}
                  className="h-8 px-2"
                >
                  {isBlueSectionOpen ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                </Button>
              </div>
            </div>
          </CardHeader>

          {isBlueSectionOpen && (
            <CardContent className="p-4 space-y-4">
              {blueDeficiencySummary.totalCount === 0 ? (
                <div className="text-center py-6 text-sm text-muted-foreground">
                  Mavi etiketli asansörlerde henüz PDF’ten okunmuş uygunsuzluk bulunmuyor. Sağ üstteki <strong>"Mavi Etiket PDF'lerini Oku"</strong> butonuna basarak raporları tarayabilirsiniz.
                </div>
              ) : (
                <>
                  {/* Kategori Dağılımı: Üsttekiler gibi Pasta Dilimi + Liste */}
                  <div className="flex flex-col md:flex-row items-center gap-4 border rounded-xl p-4 bg-muted/10">
                    {blueChartData.length > 0 ? (
                      <>
                        <div className="w-full md:w-1/2 h-56 relative">
                          <ResponsiveContainer width="100%" height="100%">
                            <PieChart>
                              <Pie
                                data={blueChartData}
                                cx="50%"
                                cy="50%"
                                innerRadius="60%"
                                outerRadius="90%"
                                paddingAngle={2}
                                dataKey="value"
                                onClick={(entry) =>
                                  setSelectedBlueCat(prev => (prev === entry.name ? 'ALL' : entry.name))
                                }
                                className="cursor-pointer"
                              >
                                {blueChartData.map((entry, index) => (
                                  <Cell
                                    key={`blue-cat-cell-${index}`}
                                    fill={entry.color}
                                    opacity={selectedBlueCat === 'ALL' || selectedBlueCat === entry.name ? 1 : 0.3}
                                  />
                                ))}
                              </Pie>
                              <Tooltip content={<CustomTooltip />} />
                            </PieChart>
                          </ResponsiveContainer>
                          <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none">
                            <span className="text-2xl font-bold tabular-nums">{blueChartTotal}</span>
                            <span className="text-xs text-gray-500">uygunsuzluk</span>
                          </div>
                        </div>

                        <div className="w-full md:w-1/2 flex flex-col justify-center space-y-1.5 pl-0 md:pl-4 text-sm overflow-y-auto max-h-[210px]">
                          {selectedBlueCat !== 'ALL' && (
                            <div className="flex justify-end pb-1">
                              <button
                                type="button"
                                onClick={() => setSelectedBlueCat('ALL')}
                                className="text-xs text-blue-600 hover:underline font-medium cursor-pointer"
                              >
                                Tüm Kategorileri Göster
                              </button>
                            </div>
                          )}
                          {blueChartData.map((entry, index) => {
                            const isActive = selectedBlueCat === entry.name;
                            const percentage = blueChartTotal > 0 ? ((entry.value / blueChartTotal) * 100).toFixed(1) : '0.0';
                            return (
                              <div
                                key={index}
                                className={`flex items-center justify-between cursor-pointer p-1.5 rounded hover:bg-gray-100 dark:hover:bg-muted ${
                                  isActive ? 'bg-blue-50 dark:bg-blue-950/40 font-semibold ring-1 ring-blue-300' : ''
                                }`}
                                onClick={() => setSelectedBlueCat(isActive ? 'ALL' : entry.name)}
                              >
                                <div className="flex items-center gap-2 overflow-hidden">
                                  <div className="w-3 h-3 rounded-full flex-shrink-0" style={{ backgroundColor: entry.color }} />
                                  <span className="truncate" title={entry.name}>{entry.name}</span>
                                </div>
                                <div className="flex gap-2 text-gray-600 dark:text-gray-300 flex-shrink-0 tabular-nums">
                                  <span className="font-semibold">{entry.value}</span>
                                  <span className="text-xs w-12 text-right">· {percentage}%</span>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </>
                    ) : (
                      <div className="text-sm text-muted-foreground mx-auto py-6">
                        Seçili durumda kategori verisi bulunmuyor.
                      </div>
                    )}
                  </div>

                  {/* Orta Bölüm: Seçili Kategoriye Göre Tesis Bazlı Eksik Dağılımı */}
                  <div className="rounded-lg border overflow-hidden">
                    <div className="px-3 py-2 bg-muted/40 border-b flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold">
                        Tesis Bazlı Dağılım {selectedBlueCat !== 'ALL' ? `— ${selectedBlueCat}` : '(Tüm Kategoriler)'}
                      </span>
                      {selectedBlueFacility !== 'ALL' && (
                        <button
                          type="button"
                          onClick={() => setSelectedBlueFacility('ALL')}
                          className="text-xs text-blue-600 hover:underline font-medium cursor-pointer"
                        >
                          Tüm Tesisleri Göster
                        </button>
                      )}
                    </div>
                    <div className="max-h-52 overflow-y-auto">
                      <Table>
                        <TableHeader className="bg-muted/20 sticky top-0 z-10">
                          <TableRow>
                            <TableHead>Tesis Adı</TableHead>
                            <TableHead className="w-28 text-right">Mavi Asansör</TableHead>
                            <TableHead className="w-24 text-right">Açık</TableHead>
                            <TableHead className="w-24 text-right">Giderildi</TableHead>
                            <TableHead className="w-24 text-right">Toplam</TableHead>
                          </TableRow>
                        </TableHeader>
                        <TableBody>
                          {blueFacilityBreakdown.length === 0 ? (
                            <TableRow>
                              <TableCell colSpan={5} className="text-center py-4 text-xs text-muted-foreground">
                                Bu kriterde tesis bulunmuyor.
                              </TableCell>
                            </TableRow>
                          ) : (
                            blueFacilityBreakdown.map(fac => {
                              const isSelected = selectedBlueFacility === fac.name;
                              return (
                                <TableRow
                                  key={fac.name}
                                  onClick={() => setSelectedBlueFacility(isSelected ? 'ALL' : fac.name)}
                                  className={`cursor-pointer transition-colors ${
                                    isSelected ? 'bg-blue-50 dark:bg-blue-950/40 font-semibold' : 'hover:bg-muted/50'
                                  }`}
                                >
                                  <TableCell className="text-xs">{fac.name}</TableCell>
                                  <TableCell className="text-xs text-right tabular-nums text-blue-600 font-semibold">{fac.blueElevators}</TableCell>
                                  <TableCell className="text-xs text-right tabular-nums text-amber-600 font-semibold">{fac.open}</TableCell>
                                  <TableCell className="text-xs text-right tabular-nums text-emerald-600 font-semibold">{fac.resolved}</TableCell>
                                  <TableCell className="text-xs text-right tabular-nums font-bold">{fac.total}</TableCell>
                                </TableRow>
                              );
                            })
                          )}
                        </TableBody>
                      </Table>
                    </div>
                  </div>

                  {/* Alt Liste: Tesis Adı, Madde, Kategori, Uygunsuzluk, Rapor, Durum, İşlem */}
                  <div className="rounded-lg border overflow-hidden">
                    <div className="max-h-[420px] overflow-y-auto">
                      <Table>
                        <TableHeader className="bg-muted/40 sticky top-0 z-10">
                          <TableRow>
                            <TableHead className="w-44">Tesis Adı</TableHead>
                            <TableHead className="w-24">Madde</TableHead>
                            <TableHead className="w-48">Kategori</TableHead>
                            <TableHead>Uygunsuzluk</TableHead>
                            <TableHead className="w-20 text-center">Rapor</TableHead>
                            <TableHead className="w-28">Durum</TableHead>
                            <TableHead className="w-28 text-right">İşlem</TableHead>
                          </TableRow>
                        </TableHeader>
                        <TableBody>
                          {filteredBlueItems.length === 0 ? (
                            <TableRow>
                              <TableCell colSpan={7} className="text-center py-6 text-sm text-muted-foreground">
                                Seçili filtrede uygunsuzluk bulunmuyor.
                              </TableCell>
                            </TableRow>
                          ) : (
                            filteredBlueItems.map(item => {
                              const isResolved = item.status === 'Giderildi';
                              return (
                                <TableRow key={item.id} className={isResolved ? 'opacity-60' : ''}>
                                  <TableCell className="text-xs font-medium">{item.facilityName}</TableCell>
                                  <TableCell className="text-xs font-mono">{item.code || '-'}</TableCell>
                                  <TableCell>
                                    <Badge
                                      variant="outline"
                                      className="text-[11px] font-medium whitespace-nowrap"
                                      style={{ borderColor: item.categoryColor, color: item.categoryColor }}
                                    >
                                      {item.categoryName}
                                    </Badge>
                                  </TableCell>
                                  <TableCell className="text-xs leading-relaxed">{item.description}</TableCell>
                                  <TableCell className="text-center">
                                    {item.reportUrl ? (
                                      <Button
                                        variant="ghost"
                                        size="icon"
                                        title="PDF Raporunu Görüntüle"
                                        onClick={() => setPdfReportUrl(BASE_URL + item.reportUrl)}
                                        className="text-blue-500 hover:text-blue-700 h-7 w-7"
                                      >
                                        <FileText className="h-4 w-4" />
                                      </Button>
                                    ) : (
                                      <span className="text-xs text-muted-foreground">-</span>
                                    )}
                                  </TableCell>
                                  <TableCell>
                                    <Badge className={isResolved ? 'bg-emerald-600 text-white text-[11px]' : 'bg-amber-500 text-white text-[11px]'}>
                                      {item.status}
                                    </Badge>
                                  </TableCell>
                                  <TableCell className="text-right">
                                    <Button
                                      variant={isResolved ? 'outline' : 'default'}
                                      size="sm"
                                      disabled={updatingDefId === item.id}
                                      onClick={() => handleQuickToggleDeficiency(item)}
                                      className={`h-7 text-[11px] px-2.5 ${!isResolved ? 'bg-emerald-600 hover:bg-emerald-700 text-white' : ''}`}
                                    >
                                      <CheckCircle2 className="w-3.5 h-3.5 mr-1" />
                                      {isResolved ? 'Tekrar Aç' : 'Giderildi'}
                                    </Button>
                                  </TableCell>
                                </TableRow>
                              );
                            })
                          )}
                        </TableBody>
                      </Table>
                    </div>
                  </div>
                </>
              )}
            </CardContent>
          )}
        </Card>
      )}

      {/* PDF Rapor Görüntüleyici Dialog */}
      <Dialog open={!!pdfReportUrl} onOpenChange={(open) => !open && setPdfReportUrl(null)}>
        <DialogContent className="max-w-5xl w-[90vw] h-[85vh] flex flex-col p-0 overflow-hidden">
          <DialogHeader className="p-4 border-b flex flex-row items-center justify-between flex-none bg-white dark:bg-card">
            <DialogTitle>Muayene Raporu</DialogTitle>
            <div className="mr-8 mt-0 pt-0">
              <Button variant="outline" size="sm" onClick={() => window.open(pdfReportUrl || '', '_blank')} className="hidden sm:flex">
                <ExternalLink className="w-4 h-4 mr-2" />
                Yeni Sekmede Aç
              </Button>
            </div>
          </DialogHeader>
          <div className="flex-1 bg-gray-100 overflow-hidden relative">
            {pdfReportUrl && (
              <iframe src={pdfReportUrl} className="w-full h-full border-0 absolute inset-0" title="PDF Raporu" />
            )}
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
