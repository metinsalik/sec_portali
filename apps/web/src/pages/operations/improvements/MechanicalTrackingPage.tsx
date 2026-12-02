import React, { useState, useEffect } from 'react';
import { useParams, useOutletContext } from 'react-router-dom';
import { Wrench } from 'lucide-react';
import { type ImprovementRecord, type FacilityOption, MECHANICAL_SHEETS } from './types';
import { ImprovementTable } from './ImprovementTable';
import { PeriodicControlPanel } from './PeriodicControlPanel';
import { CreateRecordDialog } from './ImprovementRecordDialogs';

const API = import.meta.env.VITE_API_URL || '';

export const MechanicalTrackingPage: React.FC = () => {
  const { subCategory } = useParams<{ subCategory: string }>();

  const { selectedFacilityId, setSelectedFacilityId, facilities } = useOutletContext<{
    selectedFacilityId: string;
    setSelectedFacilityId?: (id: string) => void;
    facilities: FacilityOption[];
  }>();

  // Aktif sekmeyi bul
  const activeSheet = MECHANICAL_SHEETS.find(s => s.path === subCategory) || MECHANICAL_SHEETS[0];

  const [records, setRecords] = useState<ImprovementRecord[]>([]);
  const [loading, setLoading] = useState(true);

  const [showAddFindingModal, setShowAddFindingModal] = useState(false);
  const [findingFacilityId, setFindingFacilityId] = useState<string | undefined>();
  const [findingReportId, setFindingReportId] = useState<string | undefined>();
  const [findingEquipmentName, setFindingEquipmentName] = useState<string | undefined>();
  const [pkRefreshTrigger, setPkRefreshTrigger] = useState(0);

  const handleOpenAddFinding = (facId?: string, repId?: string, eqName?: string) => {
    setFindingFacilityId(facId);
    setFindingReportId(repId);
    setFindingEquipmentName(eqName);
    setShowAddFindingModal(true);
  };

  const fetchRecords = async () => {
    try {
      setLoading(true);
      const token = localStorage.getItem('token');
      const url = `${API}/api/operations/improvements/records?sheetType=${activeSheet.key}&facilityId=${selectedFacilityId}&limit=all`;
      const res = await fetch(url, {
        headers: { 'Authorization': token ? `Bearer ${token}` : '' }
      });
      const data = await res.json();
      if (data.success) {
        setRecords(data.data);
      }
    } catch (err) {
      console.error('Error fetching mechanical records:', err);
    } finally {
      setLoading(false);
    }
  };

  const handleRefreshAll = () => {
    fetchRecords();
    setPkRefreshTrigger(prev => prev + 1);
  };

  useEffect(() => {
    fetchRecords();
  }, [activeSheet.key, selectedFacilityId]);

  return (
    <div className="space-y-4 max-w-7xl mx-auto">

      {/* Üst Sekme Başlığı */}
      <div className="flex items-center gap-3">
        <div className="w-10 h-10 rounded-xl bg-cyan-100 dark:bg-cyan-950/60 text-cyan-600 dark:text-cyan-400 flex items-center justify-center font-bold shrink-0">
          <Wrench className="w-5 h-5" />
        </div>
        <div>
          <h2 className="text-xl font-bold text-slate-900 dark:text-white tracking-tight">
            {activeSheet.name}
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Mekanik tesisat, iklimlendirme, diğer özel ekipmanlar ve yıllık periyodik kontrol takibi.
          </p>
        </div>
      </div>

      {/* Tüm Mekanik Emniyet Sekmeleri İçin Periyodik Kontrol Takip Paneli (1 Yıl Süreli) */}
      <PeriodicControlPanel
        sheetType={activeSheet.key}
        sheetTitle={activeSheet.name}
        facilities={facilities}
        selectedFacilityId={selectedFacilityId}
        onFacilityChange={setSelectedFacilityId}
        onOpenAddFinding={handleOpenAddFinding}
        refreshTrigger={pkRefreshTrigger}
      />

      {/* Tablo Bileşeni */}
      <ImprovementTable
        records={records}
        loading={loading}
        sheetTitle={activeSheet.name}
        sheetType={activeSheet.key}
        onRefresh={handleRefreshAll}
        facilities={facilities}
        selectedFacilityId={selectedFacilityId}
      />

      {showAddFindingModal && (
        <CreateRecordDialog
          sheetType={activeSheet.key}
          defaultFacilityId={findingFacilityId || selectedFacilityId}
          initialPeriodicReportId={findingReportId}
          initialEquipmentName={findingEquipmentName}
          facilities={facilities}
          onClose={() => {
            setShowAddFindingModal(false);
            setFindingFacilityId(undefined);
            setFindingReportId(undefined);
            setFindingEquipmentName(undefined);
          }}
          onSuccess={handleRefreshAll}
        />
      )}

    </div>
  );
};
export default MechanicalTrackingPage;
