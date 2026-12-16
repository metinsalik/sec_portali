import React, { useState, useEffect } from 'react';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { PlusCircle, Trash2, Download, Upload, Edit, FileSearch, CheckCircle2, AlertTriangle } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { toast } from 'sonner';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from '@/components/ui/dialog';
import { elevatorSettingsService } from '../../../services/elevator-settings.service';
import { elevatorService } from '../../../services/elevator.service';

export default function ElevatorSettings() {
  const [facilityId, setFacilityId] = useState<string>(
    localStorage.getItem('activeFacilityId') || 'all'
  );

  const [brands, setBrands] = useState<any[]>([]);
  const [companies, setCompanies] = useState<any[]>([]);
  const [types, setTypes] = useState<any[]>([]);
  const [statuses, setStatuses] = useState<any[]>([]);
  const [labels, setLabels] = useState<any[]>([]);
  const [deficiencyCategories, setDeficiencyCategories] = useState<any[]>([]);

  const [newBrand, setNewBrand] = useState('');
  const [newCompany, setNewCompany] = useState('');
  const [newType, setNewType] = useState('');
  const [newStatus, setNewStatus] = useState('');
  const [newLabel, setNewLabel] = useState('');
  const [newLabelColor, setNewLabelColor] = useState('');
  const [newCatName, setNewCatName] = useState('');
  const [newCatPrefixes, setNewCatPrefixes] = useState('');
  const [newCatKeywords, setNewCatKeywords] = useState('');
  const [newCatColor, setNewCatColor] = useState('#3b82f6');
  const [isUploading, setIsUploading] = useState(false);

  // Mavi Etiket PDF Tarama State'i
  const [isScanningPdfs, setIsScanningPdfs] = useState(false);
  const [scanResult, setScanResult] = useState<any | null>(null);

  // Düzenleme (Edit) State'i
  const [editingItem, setEditingItem] = useState<{
    type: string;
    id: string;
    name: string;
    color?: string;
    codePrefixes?: string;
    keywords?: string;
  } | null>(null);
  const [editName, setEditName] = useState('');
  const [editColor, setEditColor] = useState('');
  const [editPrefixes, setEditPrefixes] = useState('');
  const [editKeywords, setEditKeywords] = useState('');
  const [isSavingEdit, setIsSavingEdit] = useState(false);

  const handleDownloadTemplate = async () => {
    try {
      await elevatorService.downloadTemplate();
      toast.success('Şablon indiriliyor...');
    } catch (e) {
      toast.error('Şablon indirilemedi');
    }
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setIsUploading(true);
    try {
      const res = await elevatorService.importExcel(facilityId, file);
      toast.success(`${res.importedCount || 0} adet asansör başarıyla içe aktarıldı`);
    } catch (error: any) {
      toast.error(error.message || 'İçe aktarma hatası');
    } finally {
      setIsUploading(false);
      e.target.value = '';
    }
  };

  const loadAll = async () => {
    try {
      const [b, c, t, s, l, dc] = await Promise.all([
        elevatorSettingsService.getBrands('all'),
        elevatorSettingsService.getMaintenanceCompanies('all'),
        elevatorSettingsService.getTypes('all'),
        elevatorSettingsService.getStatuses('all'),
        elevatorSettingsService.getLabels('all'),
        elevatorSettingsService.getDeficiencyCategories('all')
      ]);
      setBrands(b);
      setCompanies(c);
      setTypes(t);
      setStatuses(s);
      setLabels(l);
      setDeficiencyCategories(Array.isArray(dc) ? dc : []);
    } catch (e) {
      toast.error('Ayarlar yüklenemedi');
    }
  };

  useEffect(() => {
    const handleFacilityChanged = () => {
      const current = localStorage.getItem('activeFacilityId') || 'all';
      setFacilityId(current);
      loadAll();
    };

    window.addEventListener('facilityChanged', handleFacilityChanged);
    loadAll();

    return () => {
      window.removeEventListener('facilityChanged', handleFacilityChanged);
    };
  }, []);

  const handleAddBrand = async () => {
    if (!newBrand) return;
    try {
      await elevatorSettingsService.addBrand({ facilityId: 'all', name: newBrand });
      setNewBrand('');
      loadAll();
      toast.success('Firma eklendi');
    } catch (e) {
      toast.error('Hata oluştu');
    }
  };

  const handleAddCompany = async () => {
    if (!newCompany) return;
    try {
      await elevatorSettingsService.addMaintenanceCompany({ facilityId: 'all', name: newCompany });
      setNewCompany('');
      loadAll();
      toast.success('Bakım firması eklendi');
    } catch (e) {
      toast.error('Hata oluştu');
    }
  };

  const handleAddType = async () => {
    if (!newType) return;
    try {
      await elevatorSettingsService.addType({ facilityId: 'all', name: newType });
      setNewType('');
      loadAll();
      toast.success('Tür eklendi');
    } catch (e) {
      toast.error('Hata oluştu');
    }
  };

  const handleAddStatus = async () => {
    if (!newStatus) return;
    try {
      await elevatorSettingsService.addStatus({ facilityId: 'all', name: newStatus });
      setNewStatus('');
      loadAll();
      toast.success('Durum eklendi');
    } catch (e) {
      toast.error('Hata oluştu');
    }
  };

  const handleAddLabel = async () => {
    if (!newLabel) return;
    try {
      await elevatorSettingsService.addLabel({ facilityId: 'all', name: newLabel, color: newLabelColor });
      setNewLabel('');
      setNewLabelColor('');
      loadAll();
      toast.success('Etiket eklendi');
    } catch (e) {
      toast.error('Hata oluştu');
    }
  };

  const handleAddDeficiencyCategory = async () => {
    if (!newCatName.trim()) {
      toast.error('Kategori adı zorunludur');
      return;
    }
    try {
      await elevatorSettingsService.addDeficiencyCategory({
        facilityId: 'all',
        name: newCatName.trim(),
        codePrefixes: newCatPrefixes.trim() || undefined,
        keywords: newCatKeywords.trim() || undefined,
        color: newCatColor || '#3b82f6'
      });
      setNewCatName('');
      setNewCatPrefixes('');
      setNewCatKeywords('');
      loadAll();
      toast.success('Uygunsuzluk kategorisi eklendi');
    } catch (e) {
      toast.error('Kategori eklenemedi');
    }
  };

  const handleScanBluePdfs = async (dryRun: boolean) => {
    setIsScanningPdfs(true);
    try {
      const res = await elevatorService.scanBluePdfs(facilityId, dryRun);
      setScanResult(res);
      if (dryRun) {
        toast.info(`${res.parsedCount} PDF tarandı, ${res.totalDeficiencies} uygunsuzluk tespit edildi (Önizleme).`);
      } else {
        toast.success(`${res.parsedCount} PDF işlendi ve ${res.totalDeficiencies} uygunsuzluk kaydedildi.`);
      }
    } catch (e: any) {
      toast.error(e.message || 'PDF tarama sırasında hata oluştu');
    } finally {
      setIsScanningPdfs(false);
    }
  };

  const handleDelete = async (type: string, id: string) => {
    if (!confirm('Emin misiniz?')) return;
    try {
      if (type === 'brand') await elevatorSettingsService.deleteBrand(id);
      if (type === 'company') await elevatorSettingsService.deleteMaintenanceCompany(id);
      if (type === 'type') await elevatorSettingsService.deleteType(id);
      if (type === 'status') await elevatorSettingsService.deleteStatus(id);
      if (type === 'label') await elevatorSettingsService.deleteLabel(id);
      if (type === 'deficiencyCategory') await elevatorSettingsService.deleteDeficiencyCategory(id);
      loadAll();
      toast.success('Silindi');
    } catch (e) {
      toast.error('Silinemedi');
    }
  };

  const handleToggle = async (type: string, id: string, isActive: boolean) => {
    try {
      if (type === 'brand') await elevatorSettingsService.toggleBrand(id, isActive);
      if (type === 'company') await elevatorSettingsService.toggleMaintenanceCompany(id, isActive);
      if (type === 'type') await elevatorSettingsService.toggleType(id, isActive);
      if (type === 'status') await elevatorSettingsService.toggleStatus(id, isActive);
      if (type === 'label') await elevatorSettingsService.toggleLabel(id, isActive);
      if (type === 'deficiencyCategory') await elevatorSettingsService.toggleDeficiencyCategory(id, isActive);
      loadAll();
    } catch (e) {
      toast.error('Güncellenemedi');
    }
  };

  const handleStartEdit = (type: string, item: any) => {
    setEditingItem({
      type,
      id: item.id,
      name: item.name,
      color: item.color,
      codePrefixes: item.codePrefixes || '',
      keywords: item.keywords || '',
    });
    setEditName(item.name || '');
    setEditColor(item.color || '');
    setEditPrefixes(item.codePrefixes || '');
    setEditKeywords(item.keywords || '');
  };

  const handleSaveEdit = async () => {
    if (!editingItem || !editName.trim()) {
      toast.error('İsim alanı boş bırakılamaz');
      return;
    }

    setIsSavingEdit(true);
    try {
      const { type, id } = editingItem;
      if (type === 'brand') {
        await elevatorSettingsService.updateBrand(id, { name: editName });
      } else if (type === 'company') {
        await elevatorSettingsService.updateMaintenanceCompany(id, { name: editName });
      } else if (type === 'type') {
        await elevatorSettingsService.updateType(id, { name: editName });
      } else if (type === 'status') {
        await elevatorSettingsService.updateStatus(id, { name: editName });
      } else if (type === 'label') {
        await elevatorSettingsService.updateLabel(id, { name: editName, color: editColor });
      } else if (type === 'deficiencyCategory') {
        await elevatorSettingsService.updateDeficiencyCategory(id, {
          name: editName,
          codePrefixes: editPrefixes,
          keywords: editKeywords,
          color: editColor,
        });
      }

      toast.success('Güncelleme başarılı');
      setEditingItem(null);
      loadAll();
    } catch (e: any) {
      toast.error(e.message || 'Güncellenemedi');
    } finally {
      setIsSavingEdit(false);
    }
  };

  const renderTable = (data: any[], type: string, value: string, setter: any, handler: any, colorValue?: string, colorSetter?: any) => (
    <div className="space-y-4">
      <div className="flex items-center gap-2">
        <Input placeholder="Yeni Değer..." value={value} onChange={e => setter(e.target.value)} className="max-w-xs" />
        {colorSetter && (
          <Input placeholder="Renk Kodu (örn: #ff0000)" value={colorValue} onChange={e => colorSetter(e.target.value)} className="max-w-xs" />
        )}
        <Button onClick={handler}><PlusCircle className="w-4 h-4 mr-2"/> Ekle</Button>
      </div>
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Adı</TableHead>
            {colorSetter && <TableHead>Renk</TableHead>}
            <TableHead>Aktif</TableHead>
            <TableHead className="w-28 text-right">İşlemler</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {(data || []).map(item => (
            <TableRow key={item.id}>
              <TableCell>{item.name}</TableCell>
              {colorSetter && (
                <TableCell>
                  {item.color ? <div className="flex items-center gap-2"><div className="w-4 h-4 rounded-full" style={{ backgroundColor: item.color }}/>{item.color}</div> : '-'}
                </TableCell>
              )}
              <TableCell>
                <Switch checked={item.isActive} onCheckedChange={(v) => handleToggle(type, item.id, v)} />
              </TableCell>
              <TableCell className="text-right space-x-1">
                <Button variant="ghost" size="icon" title="Düzenle" onClick={() => handleStartEdit(type, item)}>
                  <Edit className="w-4 h-4 text-blue-500" />
                </Button>
                <Button variant="ghost" size="icon" title="Sil" onClick={() => handleDelete(type, item.id)}>
                  <Trash2 className="w-4 h-4 text-red-500" />
                </Button>
              </TableCell>
            </TableRow>
          ))}
          {(!data || data.length === 0) && <TableRow><TableCell colSpan={colorSetter ? 4 : 3} className="text-center py-4">Kayıt bulunamadı.</TableCell></TableRow>}
        </TableBody>
      </Table>
    </div>
  );

  return (
    <div className="p-6 space-y-6">
      <div>
        <h2 className="text-2xl font-bold tracking-tight">Asansör Modülü Ayarları</h2>
        <p className="text-muted-foreground">Asansör markaları, bakım firmaları, türler ve etiketler gibi temel verileri buradan yönetebilirsiniz.</p>
      </div>

      <Card>
        <CardContent className="pt-6">
          <Tabs defaultValue="brands">
            <TabsList className="mb-4 flex-wrap h-auto">
              <TabsTrigger value="brands">Markalar</TabsTrigger>
              <TabsTrigger value="companies">Bakım Firmaları</TabsTrigger>
              <TabsTrigger value="types">Türler</TabsTrigger>
              <TabsTrigger value="labels">Etiketler</TabsTrigger>
              <TabsTrigger value="statuses">Durumlar</TabsTrigger>
              <TabsTrigger value="deficiency-categories">Uygunsuzluk Kategorileri & PDF</TabsTrigger>
              <TabsTrigger value="import">Toplu Yükleme</TabsTrigger>
            </TabsList>
            <TabsContent value="brands">
              <CardDescription className="mb-4">Sistemde kullanılabilecek asansör markalarını/üretici firmalarını yönetin.</CardDescription>
              {renderTable(brands, 'brand', newBrand, setNewBrand, handleAddBrand)}
            </TabsContent>
            <TabsContent value="companies">
              <CardDescription className="mb-4">Asansör bakımlarını yapan yetkili firmaları yönetin.</CardDescription>
              {renderTable(companies, 'company', newCompany, setNewCompany, handleAddCompany)}
            </TabsContent>
            <TabsContent value="types">
              <CardDescription className="mb-4">İnsan Asansörü, Yük Asansörü, Sedye Asansörü gibi türleri yönetin.</CardDescription>
              {renderTable(types, 'type', newType, setNewType, handleAddType)}
            </TabsContent>
            <TabsContent value="labels">
              <CardDescription className="mb-4">Kırmızı, Sarı, Mavi, Yeşil gibi muayene etiketlerini yönetin.</CardDescription>
              {renderTable(labels, 'label', newLabel, setNewLabel, handleAddLabel, newLabelColor, setNewLabelColor)}
            </TabsContent>
            <TabsContent value="statuses">
              <CardDescription className="mb-4">Aktif, Pasif, Devre Dışı gibi asansör durumlarını yönetin.</CardDescription>
              {renderTable(statuses, 'status', newStatus, setNewStatus, handleAddStatus)}
            </TabsContent>
            <TabsContent value="deficiency-categories" className="space-y-6">
              <div className="p-4 rounded-xl border border-blue-200 dark:border-blue-900/50 bg-blue-50/50 dark:bg-blue-950/20 space-y-3">
                <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
                  <div>
                    <h3 className="font-semibold text-base flex items-center gap-2">
                      <FileSearch className="w-5 h-5 text-blue-600" />
                      Mavi Etiketli Asansör PDF Raporlarını Tara
                    </h3>
                    <p className="text-xs text-muted-foreground mt-1">
                      Mavi etiketli ve PDF raporu yüklü asansörlerin raporlarını okuyarak EK-7 madde kodlarına ve anahtar kelimelere göre otomatik kategorize eder.
                    </p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <Button
                      variant="outline"
                      onClick={() => handleScanBluePdfs(true)}
                      disabled={isScanningPdfs}
                    >
                      {isScanningPdfs ? 'Taranıyor...' : 'Önizle (Tara)'}
                    </Button>
                    <Button
                      onClick={() => handleScanBluePdfs(false)}
                      disabled={isScanningPdfs}
                    >
                      <CheckCircle2 className="w-4 h-4 mr-2" />
                      {isScanningPdfs ? 'İşleniyor...' : 'PDF’leri Oku ve Kaydet'}
                    </Button>
                  </div>
                </div>

                {scanResult && (
                  <div className="pt-3 border-t border-blue-200/70 dark:border-blue-900/40 space-y-3">
                    <div className="flex flex-wrap gap-3 text-xs">
                      {scanResult.totalBlueElevators !== undefined && (
                        <Badge variant="outline">Toplam Mavi Asansör: {scanResult.totalBlueElevators}</Badge>
                      )}
                      <Badge variant="outline">Raporu Yüklü: {scanResult.totalBlueWithReport}</Badge>
                      <Badge className="bg-emerald-600 text-white">Okunan PDF: {scanResult.parsedCount}</Badge>
                      <Badge className="bg-blue-600 text-white">Toplam Uygunsuzluk: {scanResult.totalDeficiencies}</Badge>
                      {scanResult.zeroMatchCount > 0 && (
                        <Badge variant="outline" className="border-amber-400 text-amber-700">
                          0 Madde / Taranmış PDF: {scanResult.zeroMatchCount}
                        </Badge>
                      )}
                      {scanResult.missingFileCount > 0 && (
                        <Badge variant="destructive">Dosyası Eksik: {scanResult.missingFileCount}</Badge>
                      )}
                      {scanResult.dryRun && (
                        <Badge variant="secondary">Önizleme Modu (Henüz Kaydedilmedi)</Badge>
                      )}
                    </div>
                    <div className="max-h-64 overflow-y-auto rounded-lg border bg-background">
                      <Table>
                        <TableHeader>
                          <TableRow>
                            <TableHead>Tesis</TableHead>
                            <TableHead>Asansör</TableHead>
                            <TableHead>Durum</TableHead>
                            <TableHead>Bulgu</TableHead>
                            <TableHead>Kategoriler</TableHead>
                          </TableRow>
                        </TableHeader>
                        <TableBody>
                          {(scanResult.results || []).map((r: any, idx: number) => (
                            <TableRow key={r.elevatorId + '-' + idx}>
                              <TableCell className="text-xs">{r.facilityName}</TableCell>
                              <TableCell className="text-xs font-medium">#{r.elevatorNo} {r.elevatorName || ''}</TableCell>
                              <TableCell className="text-xs">
                                {r.status === 'ok' ? (
                                  <span className="text-emerald-600 font-medium">Okundu</span>
                                ) : r.status === 'empty_or_scanned' ? (
                                  <span className="text-amber-600 font-medium">
                                    0 Madde ({r.rawTextLength > 50 ? 'Farklı Format' : 'Taranmış/Görsel PDF'})
                                  </span>
                                ) : (
                                  <span className="text-red-600 flex items-center gap-1">
                                    <AlertTriangle className="w-3.5 h-3.5" />
                                    {r.status === 'missing_file' ? 'Dosya Yok' : 'Hata'}
                                  </span>
                                )}
                              </TableCell>
                              <TableCell className="text-xs font-bold tabular-nums">{r.foundCount}</TableCell>
                              <TableCell className="text-xs">
                                <div className="flex flex-wrap gap-1">
                                  {(r.categories || []).map((c: any) => (
                                    <Badge key={c.name} variant="outline" className="text-[10px]">
                                      {c.name}: {c.count}
                                    </Badge>
                                  ))}
                                </div>
                              </TableCell>
                            </TableRow>
                          ))}
                        </TableBody>
                      </Table>
                    </div>
                  </div>
                )}
              </div>

              <div className="space-y-4">
                <div>
                  <h4 className="font-semibold text-sm">Uygunsuzluk Kategorileri ve PDF Eşleştirme Kuralları</h4>
                  <p className="text-xs text-muted-foreground">
                    EK-7 madde kodu önekleri (örn: <code className="px-1 bg-muted rounded">1.</code>, <code className="px-1 bg-muted rounded">2.</code>) veya virgülle ayrılmış anahtar kelimeler ile PDF satırlarını otomatik sınıflandırın.
                  </p>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-5 gap-2">
                  <Input
                    placeholder="Kategori Adı *"
                    value={newCatName}
                    onChange={e => setNewCatName(e.target.value)}
                  />
                  <Input
                    placeholder="Madde Öneki (örn: 1., 2.)"
                    value={newCatPrefixes}
                    onChange={e => setNewCatPrefixes(e.target.value)}
                  />
                  <Input
                    placeholder="Anahtar Kelimeler (virgülle)"
                    value={newCatKeywords}
                    onChange={e => setNewCatKeywords(e.target.value)}
                    className="md:col-span-2"
                  />
                  <div className="flex gap-2">
                    <Input
                      type="color"
                      value={newCatColor}
                      onChange={e => setNewCatColor(e.target.value)}
                      className="w-12 p-1 cursor-pointer"
                    />
                    <Button onClick={handleAddDeficiencyCategory} className="flex-1">
                      <PlusCircle className="w-4 h-4 mr-1" /> Ekle
                    </Button>
                  </div>
                </div>

                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Kategori Adı</TableHead>
                      <TableHead>Madde Önekleri</TableHead>
                      <TableHead>Anahtar Kelimeler</TableHead>
                      <TableHead>Aktif</TableHead>
                      <TableHead className="w-28 text-right">İşlemler</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {deficiencyCategories.map(cat => (
                      <TableRow key={cat.id}>
                        <TableCell className="font-medium">
                          <div className="flex items-center gap-2">
                            <span className="w-3 h-3 rounded-full shrink-0" style={{ backgroundColor: cat.color || '#3b82f6' }} />
                            <span>{cat.name}</span>
                          </div>
                        </TableCell>
                        <TableCell className="text-xs font-mono">{cat.codePrefixes || '-'}</TableCell>
                        <TableCell className="text-xs text-muted-foreground max-w-xs truncate" title={cat.keywords || ''}>
                          {cat.keywords || '-'}
                        </TableCell>
                        <TableCell>
                          <Switch checked={cat.isActive} onCheckedChange={(v) => handleToggle('deficiencyCategory', cat.id, v)} />
                        </TableCell>
                        <TableCell className="text-right space-x-1">
                          <Button variant="ghost" size="icon" title="Düzenle" onClick={() => handleStartEdit('deficiencyCategory', cat)}>
                            <Edit className="w-4 h-4 text-blue-500" />
                          </Button>
                          <Button variant="ghost" size="icon" title="Sil" onClick={() => handleDelete('deficiencyCategory', cat.id)}>
                            <Trash2 className="w-4 h-4 text-red-500" />
                          </Button>
                        </TableCell>
                      </TableRow>
                    ))}
                    {deficiencyCategories.length === 0 && (
                      <TableRow><TableCell colSpan={5} className="text-center py-4">Kategori bulunamadı.</TableCell></TableRow>
                    )}
                  </TableBody>
                </Table>
              </div>
            </TabsContent>
            <TabsContent value="import">
              <CardDescription className="mb-4">Hastanelerdeki asansörleri tek tek girmek yerine Excel şablonunu doldurarak topluca sisteme yükleyebilirsiniz.</CardDescription>
              <div className="flex flex-col sm:flex-row gap-6 mt-6">
                <div className="flex-1 p-6 border rounded-lg bg-slate-50 flex flex-col items-center justify-center text-center space-y-4">
                  <Download className="w-10 h-10 text-blue-500" />
                  <div>
                    <h3 className="font-semibold text-lg">Adım 1: Şablonu İndirin</h3>
                    <p className="text-sm text-gray-500">Örnek formattaki Excel dosyasını indirin ve asansör verilerinizle doldurun.</p>
                  </div>
                  <Button variant="outline" onClick={handleDownloadTemplate}>Şablonu İndir</Button>
                </div>
                <div className="flex-1 p-6 border rounded-lg bg-slate-50 flex flex-col items-center justify-center text-center space-y-4">
                  <Upload className="w-10 h-10 text-green-500" />
                  <div>
                    <h3 className="font-semibold text-lg">Adım 2: Dosyayı Yükleyin</h3>
                    <p className="text-sm text-gray-500">Doldurduğunuz Excel dosyasını sisteme yükleyerek asansörleri topluca kaydedin.</p>
                  </div>
                  <div className="relative">
                    <Button disabled={isUploading}>{isUploading ? 'Yükleniyor...' : 'Excel Dosyası Seçin'}</Button>
                    <Input type="file" accept=".xlsx, .xls" onChange={handleFileUpload} disabled={isUploading} className="absolute inset-0 w-full h-full opacity-0 cursor-pointer" />
                  </div>
                </div>
              </div>
            </TabsContent>
          </Tabs>
        </CardContent>
      </Card>

      {/* Düzenleme (Edit) Modalı */}
      <Dialog open={!!editingItem} onOpenChange={(open) => !open && setEditingItem(null)}>
        <DialogContent className="sm:max-w-[425px]">
          <DialogHeader>
            <DialogTitle>
              {editingItem?.type === 'brand' && 'Marka Düzenle'}
              {editingItem?.type === 'company' && 'Bakım Firması Düzenle'}
              {editingItem?.type === 'type' && 'Tür Düzenle'}
              {editingItem?.type === 'status' && 'Durum Düzenle'}
              {editingItem?.type === 'label' && 'Etiket Düzenle'}
              {editingItem?.type === 'deficiencyCategory' && 'Uygunsuzluk Kategorisi Düzenle'}
            </DialogTitle>
          </DialogHeader>
          <div className="space-y-4 py-3">
            <div className="space-y-2">
              <label className="text-sm font-medium">Adı / Tanımı</label>
              <Input
                value={editName}
                onChange={(e) => setEditName(e.target.value)}
                placeholder="İsim giriniz..."
              />
            </div>
            {(editingItem?.type === 'label' || editingItem?.type === 'deficiencyCategory') && (
              <div className="space-y-2">
                <label className="text-sm font-medium">Renk Kodu</label>
                <div className="flex items-center gap-2">
                  <Input
                    value={editColor}
                    onChange={(e) => setEditColor(e.target.value)}
                    placeholder="örn: #ef4444"
                  />
                  {editColor && (
                    <div
                      className="w-8 h-8 rounded border shadow-sm shrink-0"
                      style={{ backgroundColor: editColor }}
                    />
                  )}
                </div>
              </div>
            )}
            {editingItem?.type === 'deficiencyCategory' && (
              <>
                <div className="space-y-2">
                  <label className="text-sm font-medium">Madde Kodu Önekleri (virgülle)</label>
                  <Input
                    value={editPrefixes}
                    onChange={(e) => setEditPrefixes(e.target.value)}
                    placeholder="örn: 1., 2."
                  />
                </div>
                <div className="space-y-2">
                  <label className="text-sm font-medium">Anahtar Kelimeler (virgülle)</label>
                  <Input
                    value={editKeywords}
                    onChange={(e) => setEditKeywords(e.target.value)}
                    placeholder="örn: pano, sigorta, aydınlatma"
                  />
                </div>
              </>
            )}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setEditingItem(null)} disabled={isSavingEdit}>
              İptal
            </Button>
            <Button onClick={handleSaveEdit} disabled={isSavingEdit}>
              {isSavingEdit ? 'Kaydediliyor...' : 'Kaydet'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

