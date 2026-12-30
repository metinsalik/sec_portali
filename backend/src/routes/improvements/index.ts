import { Router, Response } from 'express';
import { PrismaClient } from '@prisma/client';
import path from 'path';
import fs from 'fs';
import multer from 'multer';
import sharp from 'sharp';
import { authMiddleware, AuthRequest } from '../../middleware/auth';
import { syncImprovementHistoryToAuditFinding } from '../../services/auditImprovementSync';
import { PDFDocument } from 'pdf-lib';
import {
  parsePeriodicControlPdfBuffer,
  parseBulkPeriodicPdfBuffer,
  splitPdfPagesToFile,
} from '../../services/periodic-pdf.service';

const router = Router();
const prisma = new PrismaClient();

// Tesis adını temiz ve güvenli bir klasör ismine dönüştürür (örn: LIV VADİ -> liv_vadi)
const sanitizeFolderName = (str: string): string => {
  const trMap: Record<string, string> = {
    'ç': 'c', 'Ç': 'c', 'ğ': 'g', 'Ğ': 'g', 'ı': 'i', 'I': 'i', 'İ': 'i',
    'ö': 'o', 'Ö': 'o', 'ş': 's', 'Ş': 's', 'ü': 'u', 'Ü': 'u'
  };
  let clean = String(str || '').toLowerCase().replace(/[çÇğĞıIİöÖşŞüÜ]/g, (m) => trMap[m] || m);
  clean = clean.replace(/[^a-z0-9_-]/g, '_').replace(/_+/g, '_').replace(/^_|_$/g, '');
  return clean || 'general';
};

const uploadMemory = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 35 * 1024 * 1024, // 35MB max ham dosya boyutu
  }
});

const uploadBulkPdfMemory = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 100 * 1024 * 1024, // 100MB max toplu PK PDF boyutu
  }
});

// Tüm rotalar oturum açmış kullanıcı gerektirir
router.use(authMiddleware);

function getUser(req: AuthRequest) {
  return req.user!;
}

// Sekme normalizasyonu
export const SHEET_MAP: Record<string, { sheetType: string; moduleGroup: string; label: string }> = {
  // Denetimler (Excel'deki Denetimler sekmesi Merkezi Denetimler olarak kaydedilir)
  'Denetimler': { sheetType: 'MERKEZI_DENETIMLER', moduleGroup: 'DENETIMLER', label: 'Merkezi Denetimler' },
  'Hastane İç Denetimleri': { sheetType: 'HASTANE_IC_DENETIMLERI', moduleGroup: 'DENETIMLER', label: 'Hastane İç Denetimleri' },
  'Hastane Ic Denetimleri': { sheetType: 'HASTANE_IC_DENETIMLERI', moduleGroup: 'DENETIMLER', label: 'Hastane İç Denetimleri' },
  'Merkezi Denetimler': { sheetType: 'MERKEZI_DENETIMLER', moduleGroup: 'DENETIMLER', label: 'Merkezi Denetimler' },
  'Sağlık Denetimleri': { sheetType: 'SAGLIK_DENETIMLERI', moduleGroup: 'DENETIMLER', label: 'Sağlık Denetimleri' },
  'Saglik Denetimleri': { sheetType: 'SAGLIK_DENETIMLERI', moduleGroup: 'DENETIMLER', label: 'Sağlık Denetimleri' },
  'İtfaiye/Yangın Komisyonu Denetimleri': { sheetType: 'ITFAIYE_YANGIN_DENETIMLERI', moduleGroup: 'DENETIMLER', label: 'İtfaiye/Yangın Komisyonu Denetimleri' },
  'İtfaiye Yangın Komisyonu Denetimleri': { sheetType: 'ITFAIYE_YANGIN_DENETIMLERI', moduleGroup: 'DENETIMLER', label: 'İtfaiye/Yangın Komisyonu Denetimleri' },
  'Itfaiye Yangin Komisyonu Denetimleri': { sheetType: 'ITFAIYE_YANGIN_DENETIMLERI', moduleGroup: 'DENETIMLER', label: 'İtfaiye/Yangın Komisyonu Denetimleri' },
  'İtfaiye Denetimleri': { sheetType: 'ITFAIYE_YANGIN_DENETIMLERI', moduleGroup: 'DENETIMLER', label: 'İtfaiye/Yangın Komisyonu Denetimleri' },

  // Elektrik Emniyet Raporu
  'Elektrik PK': { sheetType: 'ELEKTRIK_PK', moduleGroup: 'ELEKTRIK', label: 'Elektrik PK' },
  'Topraklama PK': { sheetType: 'TOPRAKLAMA_PK', moduleGroup: 'ELEKTRIK', label: 'Topraklama PK' },
  'Paratoner PK': { sheetType: 'PARATONER_PK', moduleGroup: 'ELEKTRIK', label: 'Paratoner PK' },
  'Jeneratör PK': { sheetType: 'JENERATOR_PK', moduleGroup: 'ELEKTRIK', label: 'Jeneratör PK & Bakım' },
  'Jenerator PK': { sheetType: 'JENERATOR_PK', moduleGroup: 'ELEKTRIK', label: 'Jeneratör PK & Bakım' },
  'Jeneratör PK & Bakım': { sheetType: 'JENERATOR_PK', moduleGroup: 'ELEKTRIK', label: 'Jeneratör PK & Bakım' },
  'Elektrik Pano Kontrolleri': { sheetType: 'ELEKTRIK_PANO_KONTROLLERI', moduleGroup: 'ELEKTRIK', label: 'Elektrik Pano Kontrolleri' },
  'Elektrik Pano Kontolleri': { sheetType: 'ELEKTRIK_PANO_KONTROLLERI', moduleGroup: 'ELEKTRIK', label: 'Elektrik Pano Kontrolleri' },
  'Pano Kontrolleri': { sheetType: 'ELEKTRIK_PANO_KONTROLLERI', moduleGroup: 'ELEKTRIK', label: 'Elektrik Pano Kontrolleri' },
  'Enerji Analiz Raporu': { sheetType: 'ELEKTRIK_PANO_KONTROLLERI', moduleGroup: 'ELEKTRIK', label: 'Elektrik Pano Kontrolleri' },
  'Trafo': { sheetType: 'TRAFO', moduleGroup: 'ELEKTRIK', label: 'Trafo PK & Bakım' },
  'Trafo PK & Bakım': { sheetType: 'TRAFO', moduleGroup: 'ELEKTRIK', label: 'Trafo PK & Bakım' },
  'UPS': { sheetType: 'UPS', moduleGroup: 'ELEKTRIK', label: 'UPS PK & Bakım' },
  'UPS PK & Bakım': { sheetType: 'UPS', moduleGroup: 'ELEKTRIK', label: 'UPS PK & Bakım' },

  // Mekanik Emniyet Raporu
  'Kazanlar': { sheetType: 'KAZANLAR', moduleGroup: 'MEKANIK', label: 'Kazanlar' },
  'Chillerler': { sheetType: 'CHILLERLER', moduleGroup: 'MEKANIK', label: 'Chillerler' },
  'Klima Santralleri': { sheetType: 'KLIMA_SANTRALLERI', moduleGroup: 'MEKANIK', label: 'Klima Santralleri' },
  'Diğer Ekipmanlar': { sheetType: 'DIGER_MEKANIK_EKIPMANLAR', moduleGroup: 'MEKANIK', label: 'Diğer Ekipmanlar (PK)' },

  // Yangın Sistemleri Emniyet Raporu
  'Sulu Söndürme PK & Bakım': { sheetType: 'SULU_SONDURME_PK_BAKIM', moduleGroup: 'YANGIN', label: 'Sulu Söndürme PK & Bakım' },
  'Sulu Söndürme PK': { sheetType: 'SULU_SONDURME_PK_BAKIM', moduleGroup: 'YANGIN', label: 'Sulu Söndürme PK & Bakım' },
  'Sulu Söndürme': { sheetType: 'SULU_SONDURME_PK_BAKIM', moduleGroup: 'YANGIN', label: 'Sulu Söndürme PK & Bakım' },
  'Gazlı Söndürme PK & Bakım': { sheetType: 'GAZLI_SONDURME_PK_BAKIM', moduleGroup: 'YANGIN', label: 'Gazlı Söndürme PK & Bakım' },
  'Gazlı Söndürme PK': { sheetType: 'GAZLI_SONDURME_PK_BAKIM', moduleGroup: 'YANGIN', label: 'Gazlı Söndürme PK & Bakım' },
  'Gazlı Söndürme': { sheetType: 'GAZLI_SONDURME_PK_BAKIM', moduleGroup: 'YANGIN', label: 'Gazlı Söndürme PK & Bakım' },
  'Basınçlandırma Sistemleri PK & Bakım': { sheetType: 'BASINCLANDIRMA_PK_BAKIM', moduleGroup: 'YANGIN', label: 'Basınçlandırma Sistemleri PK & Bakım' },
  'Basınçlandırma Sistemleri': { sheetType: 'BASINCLANDIRMA_PK_BAKIM', moduleGroup: 'YANGIN', label: 'Basınçlandırma Sistemleri PK & Bakım' },
  'Yangın Algılama ve Uyarı Sistemleri PK & Bakım': { sheetType: 'YANGIN_ALGILAMA_PK_BAKIM', moduleGroup: 'YANGIN', label: 'Yangın Algılama ve Uyarı Sistemleri PK & Bakım' },
  'Yangın Algılama ve Uyarı Sistemleri': { sheetType: 'YANGIN_ALGILAMA_PK_BAKIM', moduleGroup: 'YANGIN', label: 'Yangın Algılama ve Uyarı Sistemleri PK & Bakım' },
  'Yangın Algılama': { sheetType: 'YANGIN_ALGILAMA_PK_BAKIM', moduleGroup: 'YANGIN', label: 'Yangın Algılama ve Uyarı Sistemleri PK & Bakım' },
};

export function parseBudget(val: any): number | null {
  if (val === undefined || val === null || val === '') return null;
  if (typeof val === 'number') return isNaN(val) ? null : val;
  if (typeof val === 'string') {
    let cleaned = val.replace(/[^0-9.,]/g, '').trim();
    if (!cleaned) return null;
    if (cleaned.includes('.') && cleaned.includes(',')) {
      cleaned = cleaned.replace(/\./g, '').replace(',', '.');
    } else if (cleaned.includes(',')) {
      cleaned = cleaned.replace(',', '.');
    }
    const num = parseFloat(cleaned);
    return isNaN(num) ? null : num;
  }
  return null;
}

export function normalizeRiskScore(val: any): string {
  const s = (val || '').toString().trim();
  if (!s) return 'Önemli';
  const lower = s.toLowerCase();
  if (lower === 'kritik') return 'Kritik';
  if (lower === 'çok yüksek' || lower === 'cok yuksek' || lower === 'yüksek' || lower === 'yuksek') return 'Yüksek';
  if (lower === 'önemli' || lower === 'onemli' || lower === 'orta') return 'Önemli';
  if (lower === 'olası' || lower === 'olasi' || lower === 'düşük' || lower === 'dusuk') return 'Olası';
  if (lower === 'önemsiz' || lower === 'onemsiz') return 'Önemsiz';
  return s;
}

export function getModuleGroup(sheetType: string, explicitGroup?: string): string {
  if (explicitGroup) return explicitGroup;
  if (['HASTANE_IC_DENETIMLERI', 'MERKEZI_DENETIMLER', 'SAGLIK_DENETIMLERI', 'ITFAIYE_YANGIN_DENETIMLERI', 'DENETIMLER'].includes(sheetType)) {
    return 'DENETIMLER';
  }
  if (['KAZANLAR', 'CHILLERLER', 'KLIMA_SANTRALLERI', 'DIGER_MEKANIK_EKIPMANLAR'].includes(sheetType)) {
    return 'MEKANIK';
  }
  if (['SULU_SONDURME_PK_BAKIM', 'GAZLI_SONDURME_PK_BAKIM', 'BASINCLANDIRMA_PK_BAKIM', 'YANGIN_ALGILAMA_PK_BAKIM'].includes(sheetType)) {
    return 'YANGIN';
  }
  return 'ELEKTRIK';
}

// 1. SADECE HASTANE OLAN TESİSLERİ GETİR
router.get('/facilities', async (req: AuthRequest, res: Response) => {
  try {
    const user = getUser(req);
    const isAdmin = user.roles?.includes('admin') || user.roles?.includes('management');

    const whereClause: any = {
      type: { in: ['Hastane', 'hastane', 'HOSPITAL', 'Hospital'] },
      isActive: true,
    };

    if (!isAdmin && user.facilities && user.facilities.length > 0) {
      whereClause.id = { in: user.facilities };
    }

    const facilities = await prisma.facility.findMany({
      where: whereClause,
      select: {
        id: true,
        name: true,
        shortName: true,
        city: true,
        _count: {
          select: {
            improvementRecords: {
              where: { isArchived: false }
            }
          }
        }
      },
      orderBy: { name: 'asc' },
    });

    res.json({
      success: true,
      data: facilities.map(f => ({
        id: f.id,
        name: f.name,
        shortName: f.shortName || f.name,
        city: f.city || '',
        recordCount: f._count.improvementRecords,
      })),
    });
  } catch (error: any) {
    console.error('Error fetching improvement facilities:', error);
    res.status(500).json({ success: false, message: error.message });
  }
});

// Risk seviyesi normalizasyon yardımcısı
function normalizeRiskKey(riskScore?: string | null): 'critical' | 'high' | 'medium' | 'low' | 'negligible' | 'unspecified' {
  const rs = (riskScore || '').trim();
  if (!rs) return 'unspecified';
  if (rs === 'Kritik') return 'critical';
  if (rs === 'Yüksek') return 'high';
  if (rs === 'Önemli') return 'medium';
  if (rs === 'Olası') return 'low';
  if (rs === 'Önemsiz') return 'negligible';
  const lower = rs.toLowerCase();
  if (lower === 'kritik') return 'critical';
  if (lower.includes('yüksek') || lower.includes('yuksek')) return 'high';
  if (lower === 'önemli' || lower === 'onemli' || lower === 'orta') return 'medium';
  if (lower === 'olası' || lower === 'olasi' || lower === 'düşük' || lower === 'dusuk') return 'low';
  if (lower === 'önemsiz' || lower === 'onemsiz') return 'negligible';
  return 'unspecified';
}

// 2. DASHBOARD ÖZET VERİLERİ (Grup ve Hastane Kırılımı)
router.get('/dashboard-stats', async (req: AuthRequest, res: Response) => {
  try {
    const { facilityId, moduleGroup } = req.query;

    const MODULE_SHEET_MAP: Record<string, string[]> = {
      DENETIMLER: ['HASTANE_IC_DENETIMLERI', 'MERKEZI_DENETIMLER', 'SAGLIK_DENETIMLERI', 'ITFAIYE_YANGIN_DENETIMLERI', 'DENETIMLER'],
      ELEKTRIK: ['ELEKTRIK_PK', 'TOPRAKLAMA_PK', 'PARATONER_PK', 'JENERATOR_PK', 'ELEKTRIK_PANO_KONTROLLERI', 'TRAFO', 'UPS'],
      MEKANIK: ['KAZANLAR', 'CHILLERLER', 'KLIMA_SANTRALLERI', 'DIGER_MEKANIK_EKIPMANLAR'],
      YANGIN: ['SULU_SONDURME_PK_BAKIM', 'GAZLI_SONDURME_PK_BAKIM', 'BASINCLANDIRMA_PK_BAKIM', 'YANGIN_ALGILAMA_PK_BAKIM'],
    };

    const user = getUser(req);
    const isAdmin = !!(user.isAdmin || user.isManagement || user.roles?.includes('admin') || user.roles?.includes('management'));

    const whereAnd: any[] = [{ isArchived: false }];

    if (!isAdmin && user.facilities && user.facilities.length > 0) {
      if (facilityId && facilityId !== 'ALL') {
        if (user.facilities.includes(facilityId as string)) {
          whereAnd.push({ facilityId: facilityId as string });
        } else {
          whereAnd.push({ facilityId: 'UNAUTHORIZED_NONE' });
        }
      } else {
        whereAnd.push({ facilityId: { in: user.facilities } });
      }
    } else if (facilityId && facilityId !== 'ALL') {
      whereAnd.push({ facilityId: facilityId as string });
    }

    if (moduleGroup && moduleGroup !== 'ALL') {
      const allowedSheets = MODULE_SHEET_MAP[moduleGroup as string] || [];
      whereAnd.push({
        OR: [
          { moduleGroup: moduleGroup as string },
          { sheetType: { in: allowedSheets } }
        ]
      });
    }

    const whereClause = whereAnd.length === 1 ? whereAnd[0] : { AND: whereAnd };

    const records = await prisma.improvementRecord.findMany({
      where: whereClause,
      select: {
        id: true,
        facilityId: true,
        moduleGroup: true,
        sheetType: true,
        category: true,
        status: true,
        progress: true,
        riskScore: true,
        assignedTo: true,
        facility: {
          select: { name: true, shortName: true }
        }
      }
    });

    // Hesaplama motoru (Devir dokümanındaki formüllere sadık)
    let total = records.length;
    let completed = 0;
    let inProgress = 0;
    let notStarted = 0;
    let cancelled = 0;
    let totalProgressSum = 0;
    let inProgressProgressSum = 0;
    let nearCompletion = 0; // >= 70
    let inExecution = 0;    // 30 - 69
    let earlyStage = 0;     // < 30
    let critical = 0;
    let high = 0;
    let medium = 0;
    let low = 0;
    let negligible = 0;
    let openCritical = 0;
    let openHigh = 0;
    let missingAssigneeTotal = 0;

    // Kategori, Sekme ve Modül Kırılımı
    const sheetCounts: Record<string, any> = {};
    const hospitalCounts: Record<string, any> = {};
    const categoryCounts: Record<string, number> = {};

    const moduleCounts: Record<string, any> = {
      DENETIMLER: { key: 'DENETIMLER', label: 'Denetimler', path: '/operations-management/improvements/denetimler/dashboard', total: 0, completed: 0, inProgress: 0, notStarted: 0, cancelled: 0, progressSum: 0, inProgressProgressSum: 0, inProgressBrackets: { nearCompletion: 0, inExecution: 0, earlyStage: 0 } },
      ELEKTRIK: { key: 'ELEKTRIK', label: 'Elektrik', path: '/operations-management/improvements/electrical/dashboard', total: 0, completed: 0, inProgress: 0, notStarted: 0, cancelled: 0, progressSum: 0, inProgressProgressSum: 0, inProgressBrackets: { nearCompletion: 0, inExecution: 0, earlyStage: 0 } },
      MEKANIK: { key: 'MEKANIK', label: 'Mekanik', path: '/operations-management/improvements/mechanical/dashboard', total: 0, completed: 0, inProgress: 0, notStarted: 0, cancelled: 0, progressSum: 0, inProgressProgressSum: 0, inProgressBrackets: { nearCompletion: 0, inExecution: 0, earlyStage: 0 } },
      YANGIN: { key: 'YANGIN', label: 'Yangın Güvenliği', path: '/operations-management/improvements/fire/dashboard', total: 0, completed: 0, inProgress: 0, notStarted: 0, cancelled: 0, progressSum: 0, inProgressProgressSum: 0, inProgressBrackets: { nearCompletion: 0, inExecution: 0, earlyStage: 0 } },
    };

    // 1. Durum Dağılımı Sayaçları (Grafik 1 - 7 Kategori)
    const statusDistribution: Record<string, number> = {
      'Tamamlandı': 0,
      'Devam Ediyor': 0,
      'Başlamadı': 0,
      'İptal Edildi': 0,
      'Açık': 0,
      'Girilmemiş': 0,
      'Tanımsız durum': 0,
    };

    // 2. Risk Dağılımı Sayaçları (Kritik, Yüksek, Önemli, Olası, Önemsiz, Girilmemiş, Tanımsız)
    const riskDistribution: Record<string, number> = {
      'Kritik': 0,
      'Yüksek': 0,
      'Önemli': 0,
      'Olası': 0,
      'Önemsiz': 0,
      'Girilmemiş': 0,
      'Tanımsız risk': 0,
    };

    records.forEach(r => {
      const isCompleted = r.status === 'Tamamlandı';
      const isInProgress = r.status === 'Devam Ediyor';
      const isNotStarted = r.status === 'Başlamadı';
      const isCancelled = r.status === 'İptal Edildi';
      const isDirectOpen = r.status === 'Açık';
      const isOpen = isInProgress || isNotStarted || isDirectOpen;
      const isHighCritical = (r.riskScore === 'Kritik' || r.riskScore === 'Yüksek');
      const isOpenHighCritical = isHighCritical && !isCompleted && !isCancelled;

      if (isCompleted) {
        completed++;
      } else if (isInProgress) {
        inProgress++;
        const p = Math.min(100, Math.max(0, r.progress || 0));
        if (p >= 70) nearCompletion++;
        else if (p >= 30) inExecution++;
        else earlyStage++;
      } else if (isNotStarted) {
        notStarted++;
      } else if (isCancelled) {
        cancelled++;
      }

      // İlerleme Yüzdesi (Progress) Katkısı
      const recProgress = isCompleted ? 100 : (isInProgress ? Math.min(100, Math.max(0, r.progress || 0)) : 0);
      if (!isCancelled) {
        totalProgressSum += recProgress;
        if (isInProgress) {
          inProgressProgressSum += recProgress;
        }
      }

      if (r.riskScore === 'Kritik') {
        critical++;
        if (isOpen) openCritical++;
      } else if (r.riskScore === 'Yüksek') {
        high++;
        if (isOpen) openHigh++;
      } else if (r.riskScore === 'Önemli') {
        medium++;
      } else if (r.riskScore === 'Olası') {
        low++;
      } else if (r.riskScore === 'Önemsiz') {
        negligible++;
      }

      // Durum Dağılımı Sınıflandırma
      const st = (r.status || '').trim();
      let isUnspecifiedStatus = false;
      if (!st) {
        statusDistribution['Girilmemiş']++;
        isUnspecifiedStatus = true;
      } else if (st === 'Tamamlandı') {
        statusDistribution['Tamamlandı']++;
      } else if (st === 'Devam Ediyor') {
        statusDistribution['Devam Ediyor']++;
      } else if (st === 'Başlamadı') {
        statusDistribution['Başlamadı']++;
      } else if (st === 'İptal Edildi') {
        statusDistribution['İptal Edildi']++;
      } else if (st === 'Açık') {
        statusDistribution['Açık']++;
      } else {
        const lowerSt = st.toLowerCase();
        if (lowerSt === 'tamamlandi' || lowerSt === 'bitti' || lowerSt === 'kapalı' || lowerSt === 'kapali') {
          statusDistribution['Tamamlandı']++;
        } else if (lowerSt === 'devam' || lowerSt === 'sürüyor') {
          statusDistribution['Devam Ediyor']++;
        } else if (lowerSt === 'baslamadi' || lowerSt === 'yeni') {
          statusDistribution['Başlamadı']++;
        } else if (lowerSt === 'iptal') {
          statusDistribution['İptal Edildi']++;
        } else if (lowerSt === 'acik') {
          statusDistribution['Açık']++;
        } else {
          statusDistribution['Tanımsız durum']++;
          isUnspecifiedStatus = true;
        }
      }

      // Risk Dağılımı Sınıflandırma
      const rs = (r.riskScore || '').trim();
      if (!rs) {
        riskDistribution['Girilmemiş']++;
      } else if (rs === 'Kritik') {
        riskDistribution['Kritik']++;
      } else if (rs === 'Yüksek') {
        riskDistribution['Yüksek']++;
      } else if (rs === 'Önemli') {
        riskDistribution['Önemli']++;
      } else if (rs === 'Olası') {
        riskDistribution['Olası']++;
      } else if (rs === 'Önemsiz') {
        riskDistribution['Önemsiz']++;
      } else {
        const lowerRs = rs.toLowerCase();
        if (lowerRs === 'kritik') {
          riskDistribution['Kritik']++;
        } else if (lowerRs === 'çok yüksek' || lowerRs === 'cok yuksek' || lowerRs === 'yüksek' || lowerRs === 'yuksek') {
          riskDistribution['Yüksek']++;
        } else if (lowerRs === 'önemli' || lowerRs === 'onemli' || lowerRs === 'orta') {
          riskDistribution['Önemli']++;
        } else if (lowerRs === 'olası' || lowerRs === 'olasi' || lowerRs === 'düşük' || lowerRs === 'dusuk') {
          riskDistribution['Olası']++;
        } else if (lowerRs === 'önemsiz' || lowerRs === 'onemsiz') {
          riskDistribution['Önemsiz']++;
        } else {
          riskDistribution['Tanımsız risk']++;
        }
      }

      // Sekme
      if (!sheetCounts[r.sheetType]) {
        sheetCounts[r.sheetType] = {
          total: 0,
          completed: 0,
          open: 0,
          inProgress: 0,
          notStarted: 0,
          openStatus: 0,
          cancelled: 0,
          openHighCritical: 0,
          critical: 0,
          durumEksik: 0,
          missingAssignee: 0,
          progressSum: 0,
          inProgressProgressSum: 0,
          completionPercentage: 0,
          weightedCompletionPercentage: 0,
          avgInProgressProgress: 0,
          inProgressBrackets: { nearCompletion: 0, inExecution: 0, earlyStage: 0 }
        };
      }
      sheetCounts[r.sheetType].total++;
      if (isCompleted) sheetCounts[r.sheetType].completed++;
      if (isInProgress) {
        sheetCounts[r.sheetType].inProgress++;
        const p = Math.min(100, Math.max(0, r.progress || 0));
        sheetCounts[r.sheetType].inProgressProgressSum = (sheetCounts[r.sheetType].inProgressProgressSum || 0) + p;
        if (p >= 70) sheetCounts[r.sheetType].inProgressBrackets.nearCompletion++;
        else if (p >= 30) sheetCounts[r.sheetType].inProgressBrackets.inExecution++;
        else sheetCounts[r.sheetType].inProgressBrackets.earlyStage++;
      }
      if (isNotStarted) sheetCounts[r.sheetType].notStarted++;
      if (isDirectOpen) sheetCounts[r.sheetType].openStatus++;
      if (isCancelled) sheetCounts[r.sheetType].cancelled++;
      if (isOpen) sheetCounts[r.sheetType].open++;
      if (isOpenHighCritical) sheetCounts[r.sheetType].openHighCritical++;
      if (r.riskScore === 'Kritik') sheetCounts[r.sheetType].critical++;
      if (isUnspecifiedStatus) sheetCounts[r.sheetType].durumEksik++;
      if (!isCancelled) sheetCounts[r.sheetType].progressSum += recProgress;
      if (!r.assignedTo || !r.assignedTo.trim()) {
        sheetCounts[r.sheetType].missingAssignee++;
        missingAssigneeTotal++;
      }

      // Modül Kırılımı (Denetimler, Elektrik, Mekanik, Yangın)
      const matchedMod = Object.keys(MODULE_SHEET_MAP).find(mg =>
        r.moduleGroup === mg || MODULE_SHEET_MAP[mg].includes(r.sheetType)
      ) || (r.moduleGroup && moduleCounts[r.moduleGroup] ? r.moduleGroup : null);

      if (matchedMod && moduleCounts[matchedMod]) {
        const mc = moduleCounts[matchedMod];
        mc.total++;
        if (isCompleted) mc.completed++;
        if (isInProgress) {
          mc.inProgress++;
          const p = Math.min(100, Math.max(0, r.progress || 0));
          mc.inProgressProgressSum += p;
          if (p >= 70) mc.inProgressBrackets.nearCompletion++;
          else if (p >= 30) mc.inProgressBrackets.inExecution++;
          else mc.inProgressBrackets.earlyStage++;
        }
        if (isNotStarted) mc.notStarted++;
        if (isCancelled) mc.cancelled++;
        if (!isCancelled) mc.progressSum += recProgress;
      }

      // Hastane
      // Hastane ve Risk Kırılımı
      const hospName = r.facility?.name || r.facility?.shortName || 'Bilinmeyen';
      const rk = normalizeRiskKey(r.riskScore);

      if (!hospitalCounts[r.facilityId]) {
        hospitalCounts[r.facilityId] = {
          hospitalId: r.facilityId,
          hospitalName: hospName,
          total: 0,
          completed: 0,
          inProgress: 0,
          notStarted: 0,
          openStatus: 0,
          cancelled: 0,
          openHighCritical: 0,
          progressSum: 0,
          completionPercentage: 0,
          weightedCompletionPercentage: 0,
          open: 0,
          risks: {
            critical: 0,
            high: 0,
            medium: 0,
            low: 0,
            negligible: 0,
            unspecified: 0,
          },
          sheets: {}
        };
      }
      hospitalCounts[r.facilityId].total++;
      if (hospitalCounts[r.facilityId].risks[rk] !== undefined) {
        hospitalCounts[r.facilityId].risks[rk]++;
      }
      if (isCompleted) hospitalCounts[r.facilityId].completed++;
      if (isInProgress) hospitalCounts[r.facilityId].inProgress++;
      if (isNotStarted) hospitalCounts[r.facilityId].notStarted++;
      if (isDirectOpen) hospitalCounts[r.facilityId].openStatus++;
      if (isCancelled) hospitalCounts[r.facilityId].cancelled++;
      if (isOpen) hospitalCounts[r.facilityId].open++;
      if (isOpenHighCritical) hospitalCounts[r.facilityId].openHighCritical++;
      if (!isCancelled) hospitalCounts[r.facilityId].progressSum += recProgress;

      // Hastane Sekme Kırılımı
      if (!hospitalCounts[r.facilityId].sheets[r.sheetType]) {
        hospitalCounts[r.facilityId].sheets[r.sheetType] = {
          total: 0,
          completed: 0,
          inProgress: 0,
          notStarted: 0,
          openStatus: 0,
          cancelled: 0,
          open: 0,
          openHighCritical: 0,
          progressSum: 0,
          completionPercentage: 0,
          weightedCompletionPercentage: 0,
          risks: {
            critical: 0,
            high: 0,
            medium: 0,
            low: 0,
            negligible: 0,
            unspecified: 0,
          },
        };
      }
      hospitalCounts[r.facilityId].sheets[r.sheetType].total++;
      if (hospitalCounts[r.facilityId].sheets[r.sheetType].risks[rk] !== undefined) {
        hospitalCounts[r.facilityId].sheets[r.sheetType].risks[rk]++;
      }
      if (isCompleted) hospitalCounts[r.facilityId].sheets[r.sheetType].completed++;
      if (isInProgress) hospitalCounts[r.facilityId].sheets[r.sheetType].inProgress++;
      if (isNotStarted) hospitalCounts[r.facilityId].sheets[r.sheetType].notStarted++;
      if (isDirectOpen) hospitalCounts[r.facilityId].sheets[r.sheetType].openStatus++;
      if (isCancelled) hospitalCounts[r.facilityId].sheets[r.sheetType].cancelled++;
      if (isOpen) hospitalCounts[r.facilityId].sheets[r.sheetType].open++;
      if (isOpenHighCritical) hospitalCounts[r.facilityId].sheets[r.sheetType].openHighCritical++;
      if (!isCancelled) hospitalCounts[r.facilityId].sheets[r.sheetType].progressSum += recProgress;

      // Kategori
      if (r.category) {
        categoryCounts[r.category] = (categoryCounts[r.category] || 0) + 1;
      }
    });

    // Her sekmenin tamamlanma ve ağırlıklı ilerleme yüzdesini hesapla
    Object.keys(sheetCounts).forEach(sKey => {
      const s = sheetCounts[sKey];
      const active = s.total - s.cancelled;
      s.completionPercentage = active > 0 ? Math.round((s.completed / active) * 10000) / 100 : 0;
      s.weightedCompletionPercentage = active > 0 ? Math.round(((s.progressSum || 0) / active) * 100) / 100 : 0;
      s.avgInProgressProgress = s.inProgress > 0 ? Math.round(((s.inProgressProgressSum || 0) / s.inProgress) * 10) / 10 : 0;
    });

    // Her ana modülün (Denetimler, Elektrik, Mekanik, Yangın) tamamlanma ve ağırlıklı ilerleme yüzdesini hesapla
    Object.keys(moduleCounts).forEach(mKey => {
      const m = moduleCounts[mKey];
      const active = m.total - m.cancelled;
      m.completionPercentage = active > 0 ? Math.round((m.completed / active) * 10000) / 100 : 0;
      m.weightedCompletionPercentage = active > 0 ? Math.round(((m.progressSum || 0) / active) * 100) / 100 : 0;
      m.avgInProgressProgress = m.inProgress > 0 ? Math.round(((m.inProgressProgressSum || 0) / m.inProgress) * 10) / 10 : 0;
    });

    // Her hastanenin tamamlanma ve ağırlıklı ilerleme yüzdesini hesapla
    Object.keys(hospitalCounts).forEach(hId => {
      const h = hospitalCounts[hId];
      const active = h.total - h.cancelled;
      h.completionPercentage = active > 0 ? Math.round((h.completed / active) * 10000) / 100 : 0;
      h.weightedCompletionPercentage = active > 0 ? Math.round(((h.progressSum || 0) / active) * 100) / 100 : 0;
    });

    // Grup genelindeki hastane karşılaştırma listesi (Hastane seçiminden bağımsız)
    let groupHospitals: any[] = [];
    if (facilityId && facilityId !== 'ALL') {
      const compWhere: any = { isArchived: false };
      if (!isAdmin && user.facilities && user.facilities.length > 0) {
        compWhere.facilityId = { in: user.facilities };
      }
      if (moduleGroup && moduleGroup !== 'ALL') {
        const allowedSheets = MODULE_SHEET_MAP[moduleGroup as string] || [];
        compWhere.OR = [
          { moduleGroup: moduleGroup as string },
          { sheetType: { in: allowedSheets } }
        ];
      }
      const allHospitalRecs = await prisma.improvementRecord.findMany({
        where: compWhere,
        select: {
          facilityId: true,
          status: true,
          progress: true,
          riskScore: true,
          facility: { select: { name: true, shortName: true } }
        }
      });
      const ghCounts: Record<string, any> = {};
      allHospitalRecs.forEach(r => {
        const isComp = r.status === 'Tamamlandı';
        const isProg = r.status === 'Devam Ediyor';
        const isNotSt = r.status === 'Başlamadı';
        const isCanc = r.status === 'İptal Edildi';
        const isDirOpen = r.status === 'Açık';
        const isOp = isProg || isNotSt || isDirOpen;
        const isHighCrit = (r.riskScore === 'Kritik' || r.riskScore === 'Yüksek');
        const isOpHighCrit = isHighCrit && !isComp && !isCanc;
        const recProgress = isComp ? 100 : (isProg ? Math.min(100, Math.max(0, r.progress || 0)) : 0);

        const hName = r.facility?.shortName || r.facility?.name || 'Bilinmeyen';
        const rk = normalizeRiskKey(r.riskScore);

        if (!ghCounts[r.facilityId]) {
          ghCounts[r.facilityId] = {
            hospitalId: r.facilityId,
            hospitalName: hName,
            total: 0,
            completed: 0,
            inProgress: 0,
            notStarted: 0,
            openStatus: 0,
            cancelled: 0,
            open: 0,
            openHighCritical: 0,
            progressSum: 0,
            completionPercentage: 0,
            weightedCompletionPercentage: 0,
            risks: {
              critical: 0,
              high: 0,
              medium: 0,
              low: 0,
              negligible: 0,
              unspecified: 0,
            },
          };
        }
        ghCounts[r.facilityId].total++;
        if (ghCounts[r.facilityId].risks[rk] !== undefined) {
          ghCounts[r.facilityId].risks[rk]++;
        }
        if (isComp) ghCounts[r.facilityId].completed++;
        if (isProg) ghCounts[r.facilityId].inProgress++;
        if (isNotSt) ghCounts[r.facilityId].notStarted++;
        if (isDirOpen) ghCounts[r.facilityId].openStatus++;
        if (isCanc) ghCounts[r.facilityId].cancelled++;
        if (isOp) ghCounts[r.facilityId].open++;
        if (isOpHighCrit) ghCounts[r.facilityId].openHighCritical++;
        if (!isCanc) ghCounts[r.facilityId].progressSum += recProgress;
      });
      Object.keys(ghCounts).forEach(hId => {
        const h = ghCounts[hId];
        const active = h.total - h.cancelled;
        h.completionPercentage = active > 0 ? Math.round((h.completed / active) * 10000) / 100 : 0;
        h.weightedCompletionPercentage = active > 0 ? Math.round(((h.progressSum || 0) / active) * 100) / 100 : 0;
      });
      groupHospitals = Object.values(ghCounts).sort((a, b) => b.total - a.total);
    } else {
      groupHospitals = Object.values(hospitalCounts).sort((a, b) => b.total - a.total);
    }

    const activeTotal = total - cancelled;
    let completionRatio = activeTotal > 0 ? (completed / activeTotal) : 0;
    let pct = Math.round(completionRatio * 10000) / 100;
    if (completionRatio < 1 && pct >= 100) {
      pct = 99.99;
    }

    const weightedRatio = activeTotal > 0 ? (totalProgressSum / activeTotal) : 0;
    const weightedPct = Math.round(weightedRatio * 100) / 100;
    const avgInProgress = inProgress > 0 ? Math.round(inProgressProgressSum / inProgress) : 0;

    // En güncel PK raporu "Uygun Değil" olan tesisleri getir (Yönetici özeti uyarısı için)
    const pkWhere: any = {};
    if (!isAdmin && user.facilities && user.facilities.length > 0) {
      pkWhere.facilityId = facilityId && facilityId !== 'ALL' && user.facilities.includes(facilityId as string)
        ? (facilityId as string)
        : { in: user.facilities };
    } else if (facilityId && facilityId !== 'ALL') {
      pkWhere.facilityId = facilityId as string;
    }
    if (moduleGroup && moduleGroup !== 'ALL') {
      const allowedSheets = MODULE_SHEET_MAP[moduleGroup as string] || [];
      pkWhere.OR = [
        { moduleGroup: moduleGroup as string },
        { sheetType: { in: allowedSheets } }
      ];
    }

    const allPkReports = await prisma.improvementPeriodicReport.findMany({
      where: pkWhere,
      include: {
        facility: { select: { id: true, name: true, shortName: true } },
        _count: {
          select: {
            records: {
              where: {
                status: { notIn: ['Tamamlandı', 'İptal Edildi'] },
                isArchived: false,
              },
            },
          },
        },
      },
      orderBy: [
        { inspectionDate: 'desc' },
        { startDate: 'desc' },
        { createdAt: 'desc' }
      ]
    });

    const latestPkByGroup: Record<string, typeof allPkReports[0]> = {};
    for (const rep of allPkReports) {
      const eqMatch = String(rep.notes || '').trim().match(/^\[Ekipman:\s*([^\]]+)\]/i);
      const eqKey = eqMatch ? eqMatch[1].trim().toLocaleLowerCase('tr-TR') : '';
      const key = `${rep.facilityId}::${rep.sheetType}::${eqKey}`;
      if (!latestPkByGroup[key]) {
        latestPkByGroup[key] = rep;
      }
    }

    const PK_SHEET_LABELS: Record<string, string> = {
      ELEKTRIK_PK: 'Elektrik PK',
      TOPRAKLAMA_PK: 'Topraklama PK',
      PARATONER_PK: 'Paratoner PK',
      JENERATOR_PK: 'Jeneratör PK & Bakım',
      ELEKTRIK_PANO_KONTROLLERI: 'Elektrik Pano Kontrolleri',
      TRAFO: 'Trafo PK & Bakım',
      UPS: 'UPS PK & Bakım',
      KAZANLAR: 'Kazanlar',
      CHILLERLER: 'Chillerler',
      KLIMA_SANTRALLERI: 'Klima Santralleri',
      DIGER_MEKANIK_EKIPMANLAR: 'Diğer Mekanik Ekipmanlar',
      SULU_SONDURME_PK_BAKIM: 'Sulu Söndürme PK & Bakım',
      GAZLI_SONDURME_PK_BAKIM: 'Gazlı Söndürme PK & Bakım',
      BASINCLANDIRMA_PK_BAKIM: 'Basınçlandırma Sistemleri PK & Bakım',
      YANGIN_ALGILAMA_PK_BAKIM: 'Yangın Algılama ve Uyarı Sistemleri PK & Bakım',
    };

    const resolvePkModuleGroup = (sheetType: string, modGroup?: string | null): 'MEKANIK' | 'ELEKTRIK' | 'YANGIN' => {
      if (['ELEKTRIK_PK', 'TOPRAKLAMA_PK', 'PARATONER_PK', 'JENERATOR_PK', 'ELEKTRIK_PANO_KONTROLLERI', 'TRAFO', 'UPS'].includes(sheetType)) {
        return 'ELEKTRIK';
      }
      if (['SULU_SONDURME_PK_BAKIM', 'GAZLI_SONDURME_PK_BAKIM', 'BASINCLANDIRMA_PK_BAKIM', 'YANGIN_ALGILAMA_PK_BAKIM'].includes(sheetType)) {
        return 'YANGIN';
      }
      if (['KAZANLAR', 'CHILLERLER', 'KLIMA_SANTRALLERI', 'DIGER_MEKANIK_EKIPMANLAR'].includes(sheetType)) {
        return 'MEKANIK';
      }
      if (modGroup === 'ELEKTRIK' || modGroup === 'YANGIN' || modGroup === 'MEKANIK') {
        return modGroup;
      }
      return 'MEKANIK';
    };

    const resolvePkReportCategory = (sheetType: string, equipmentName: string): string => {
      const eqLower = equipmentName.toLocaleLowerCase('tr-TR');
      if (sheetType === 'DIGER_MEKANIK_EKIPMANLAR') {
        if (!equipmentName) return 'Diğer Mekanik Ekipmanlar';
        const dashIdx = equipmentName.indexOf(' - ');
        return dashIdx > 0 ? equipmentName.slice(0, dashIdx).trim() : equipmentName;
      }
      if (sheetType === 'SULU_SONDURME_PK_BAKIM' && (eqLower === 'tüp' || eqLower.startsWith('yangın söndürme tüp'))) {
        return 'Yangın Söndürme Tüpü';
      }
      if (sheetType === 'ELEKTRIK_PK' && eqLower.includes('acil aydınlatma')) {
        return 'Acil Aydınlatma ve Yönlendirme';
      }
      if (sheetType === 'UPS' && eqLower.includes('akü')) {
        return 'Akü Odası';
      }
      return PK_SHEET_LABELS[sheetType] || sheetType;
    };

    const latestPkReports = Object.values(latestPkByGroup);

    const periodicControlItems = latestPkReports.map((rep) => {
      const eqMatch = String(rep.notes || '').trim().match(/^\[Ekipman:\s*([^\]]+)\]/i);
      const equipmentName = eqMatch ? eqMatch[1].trim() : '';
      const resolvedMod = resolvePkModuleGroup(rep.sheetType, rep.moduleGroup);
      const reportCategory = resolvePkReportCategory(rep.sheetType, equipmentName);
      return {
        id: rep.id,
        facilityId: rep.facilityId,
        facilityName: rep.facility?.shortName || rep.facility?.name || rep.facilityId,
        moduleGroup: resolvedMod,
        sheetType: rep.sheetType,
        reportCategory,
        equipmentName: equipmentName || PK_SHEET_LABELS[rep.sheetType] || rep.sheetType,
        reportNo: rep.reportNo,
        inspectionDate: rep.inspectionDate || rep.startDate,
        nextInspectionDate: rep.nextInspectionDate,
        result: rep.result === 'Uygun Değil' ? 'Uygun Değil' : 'Uygun',
        openFindingsCount: rep._count?.records || 0,
      };
    });

    const nonCompliantPeriodicReports = periodicControlItems
      .filter((item) => item.result === 'Uygun Değil')
      .map((item) => ({
        id: item.id,
        facilityId: item.facilityId,
        facilityName: item.facilityName,
        moduleGroup: item.moduleGroup,
        sheetType: item.sheetType,
        reportNo: item.reportNo,
        inspectionDate: item.inspectionDate,
        result: item.result,
      }));

    res.json({
      success: true,
      data: {
        summary: {
          total,
          completed,
          inProgress,
          notStarted,
          cancelled,
          open: inProgress + notStarted + (statusDistribution['Açık'] || 0),
          completionPercentage: pct,
          weightedCompletionPercentage: weightedPct,
          avgInProgressProgress: avgInProgress,
          totalProgressSum,
          inProgressBrackets: {
            nearCompletion,
            inExecution,
            earlyStage,
          },
          openCritical,
          openHigh,
          critical,
          unspecifiedStatus: statusDistribution['Girilmemiş'] + statusDistribution['Tanımsız durum'],
          missingAssignee: missingAssigneeTotal,
          risks: {
            critical,
            high,
            medium,
            low,
            negligible,
          }
        },
        statusDistribution,
        riskDistribution,
        sheets: sheetCounts,
        modules: moduleCounts,
        hospitals: Object.values(hospitalCounts).sort((a, b) => b.total - a.total),
        hospitalComparison: groupHospitals,
        categories: categoryCounts,
        nonCompliantPeriodicReports,
        periodicControlSummary: {
          items: periodicControlItems,
        },
      }
    });
  } catch (error: any) {
    console.error('Error fetching improvement dashboard stats:', error);
    res.status(500).json({ success: false, message: error.message });
  }
});

// 2.5 TERMİN TARİHİ GEÇMİŞ İŞLERİ LİSTELE (Tesis bazlı özet + tüm geciken bulgular)
router.get('/overdue', async (req: AuthRequest, res: Response) => {
  try {
    const { facilityId } = req.query;
    const user = getUser(req);
    const isAdmin = !!(user.isAdmin || user.isManagement || user.roles?.includes('admin') || user.roles?.includes('management'));

    const startOfToday = new Date();
    startOfToday.setHours(0, 0, 0, 0);

    const where: any = {
      isArchived: false,
      dueDate: { lt: startOfToday },
      status: { notIn: ['Tamamlandı', 'İptal Edildi'] },
    };

    if (!isAdmin && user.facilities && user.facilities.length > 0) {
      if (facilityId && facilityId !== 'ALL') {
        where.facilityId = user.facilities.includes(facilityId as string)
          ? (facilityId as string)
          : 'UNAUTHORIZED_NONE';
      } else {
        where.facilityId = { in: user.facilities };
      }
    } else if (facilityId && facilityId !== 'ALL') {
      where.facilityId = facilityId as string;
    }

    const records = await prisma.improvementRecord.findMany({
      where,
      include: {
        facility: { select: { id: true, name: true, shortName: true } },
        histories: {
          orderBy: { createdAt: 'desc' },
          take: 5,
        },
        verifications: {
          orderBy: { createdAt: 'desc' },
          take: 3,
        },
      },
      orderBy: [
        { dueDate: 'asc' },
        { createdAt: 'desc' },
      ],
    });

    const nowMs = startOfToday.getTime();
    const facMap: Record<string, {
      facilityId: string;
      facilityName: string;
      count: number;
      criticalCount: number;
      highCount: number;
      maxOverdueDays: number;
    }> = {};

    records.forEach((r) => {
      const fName = r.facility?.shortName || r.facility?.name || r.facilityId;
      if (!facMap[r.facilityId]) {
        facMap[r.facilityId] = {
          facilityId: r.facilityId,
          facilityName: fName,
          count: 0,
          criticalCount: 0,
          highCount: 0,
          maxOverdueDays: 0,
        };
      }
      const entry = facMap[r.facilityId];
      entry.count++;
      if (r.riskScore === 'Kritik') entry.criticalCount++;
      if (r.riskScore === 'Yüksek') entry.highCount++;
      if (r.dueDate) {
        const diffDays = Math.max(1, Math.ceil((nowMs - new Date(r.dueDate).getTime()) / (1000 * 60 * 60 * 24)));
        if (diffDays > entry.maxOverdueDays) entry.maxOverdueDays = diffDays;
      }
    });

    const facilitySummary = Object.values(facMap).sort((a, b) => b.count - a.count);

    res.json({
      success: true,
      data: records,
      facilitySummary,
    });
  } catch (error: any) {
    console.error('Error fetching overdue improvement records:', error);
    res.status(500).json({ success: false, message: error.message });
  }
});

// 3. KAYITLARI LİSTELE (Filtreleme, Sekme ve Arama Destekli)
router.get('/records', async (req: AuthRequest, res: Response) => {
  try {
    const {
      facilityId,
      moduleGroup,
      sheetType,
      riskScore,
      status,
      category,
      search,
      page = '1',
      limit = '500',
    } = req.query;

    const user = getUser(req);
    const isAdmin = !!(user.isAdmin || user.isManagement || user.roles?.includes('admin') || user.roles?.includes('management'));

    const whereClause: any = { isArchived: false };

    if (!isAdmin && user.facilities && user.facilities.length > 0) {
      if (facilityId && facilityId !== 'ALL') {
        if (user.facilities.includes(facilityId as string)) {
          whereClause.facilityId = facilityId as string;
        } else {
          whereClause.facilityId = 'UNAUTHORIZED_NONE';
        }
      } else {
        whereClause.facilityId = { in: user.facilities };
      }
    } else if (facilityId && facilityId !== 'ALL') {
      whereClause.facilityId = facilityId as string;
    }
    if (moduleGroup && moduleGroup !== 'ALL') {
      whereClause.moduleGroup = moduleGroup as string;
    }
    if (sheetType && sheetType !== 'ALL') {
      whereClause.sheetType = sheetType as string;
    }
    if (riskScore && riskScore !== 'ALL') {
      whereClause.riskScore = riskScore as string;
    }
    if (status && status !== 'ALL') {
      whereClause.status = status as string;
    }
    if (category && category !== 'ALL') {
      whereClause.category = category as string;
    }

    if (search) {
      const q = String(search).trim();
      whereClause.OR = [
        { finding: { contains: q, mode: 'insensitive' } },
        { location: { contains: q, mode: 'insensitive' } },
        { equipment: { contains: q, mode: 'insensitive' } },
        { equipmentNo: { contains: q, mode: 'insensitive' } },
        { equipmentName: { contains: q, mode: 'insensitive' } },
        { assignedTo: { contains: q, mode: 'insensitive' } },
        { actionPlan: { contains: q, mode: 'insensitive' } },
        { currentNote: { contains: q, mode: 'insensitive' } },
        { technicalManagerDesc: { contains: q, mode: 'insensitive' } },
        { discoveryNotes: { contains: q, mode: 'insensitive' } },
      ];
    }

    const p = parseInt(page as string, 10) || 1;
    const rawLimit = String(limit || '').toLowerCase().trim();
    const isUnlimited = rawLimit === 'all' || rawLimit === '0' || rawLimit === '-1';
    const l = isUnlimited ? 50000 : Math.min(parseInt(limit as string, 10) || 500, 50000);
    const skip = isUnlimited ? 0 : (p - 1) * l;

    const [total, records] = await Promise.all([
      prisma.improvementRecord.count({ where: whereClause }),
      prisma.improvementRecord.findMany({
        where: whereClause,
        include: {
          facility: {
            select: { id: true, name: true, shortName: true }
          },
          histories: {
            orderBy: { createdAt: 'desc' },
            take: 3,
          }
        },
        orderBy: [
          { rowNo: 'asc' },
          { createdAt: 'desc' }
        ],
        skip,
        take: l,
      })
    ]);

    res.json({
      success: true,
      data: records,
      pagination: {
        page: p,
        limit: l,
        total,
        totalPages: Math.ceil(total / l),
      }
    });
  } catch (error: any) {
    console.error('Error fetching improvement records:', error);
    res.status(500).json({ success: false, message: error.message });
  }
});

// 4. KRİTİK MADDELER HAVUZU (Tüm Sekmelerdeki Kritik Kayıtlar)
router.get('/critical', async (req: AuthRequest, res: Response) => {
  try {
    const { facilityId, status, sheetType } = req.query;

    const user = getUser(req);
    const isAdmin = !!(user.isAdmin || user.isManagement || user.roles?.includes('admin') || user.roles?.includes('management'));

    const whereClause: any = {
      isArchived: false,
      riskScore: 'Kritik',
    };

    if (!isAdmin && user.facilities && user.facilities.length > 0) {
      if (facilityId && facilityId !== 'ALL') {
        if (user.facilities.includes(facilityId as string)) {
          whereClause.facilityId = facilityId as string;
        } else {
          whereClause.facilityId = 'UNAUTHORIZED_NONE';
        }
      } else {
        whereClause.facilityId = { in: user.facilities };
      }
    } else if (facilityId && facilityId !== 'ALL') {
      whereClause.facilityId = facilityId as string;
    }
    if (status && status !== 'ALL') {
      whereClause.status = status as string;
    }
    if (sheetType && sheetType !== 'ALL') {
      whereClause.sheetType = sheetType as string;
    }

    const records = await prisma.improvementRecord.findMany({
      where: whereClause,
      include: {
        facility: {
          select: { id: true, name: true, shortName: true }
        }
      },
      orderBy: [
        { facility: { name: 'asc' } },
        { sheetType: 'asc' },
        { rowNo: 'asc' }
      ]
    });

    res.json({
      success: true,
      data: records,
      total: records.length,
    });
  } catch (error: any) {
    console.error('Error fetching critical improvements:', error);
    res.status(500).json({ success: false, message: error.message });
  }
});

// 4.5 FOTOĞRAF VE DOKÜMAN YÜKLEME (WebP Sıkıştırmalı & Tesis Bazlı Klasörleme)
router.post('/upload', uploadMemory.array('files', 10), async (req: AuthRequest, res: Response) => {
  try {
    const rawFiles = req.files as Express.Multer.File[];
    if (!rawFiles || rawFiles.length === 0) {
      return res.status(400).json({ success: false, message: 'Yüklenecek dosya seçilmedi.' });
    }

    const { facilityId, facilityName } = req.query as Record<string, string>;
    let folderName = 'general';

    if (facilityName && typeof facilityName === 'string' && facilityName.trim() !== '' && facilityName !== 'undefined') {
      folderName = sanitizeFolderName(facilityName);
    } else if (facilityId && facilityId !== 'ALL' && facilityId !== 'general') {
      const fac = await prisma.facility.findUnique({
        where: { id: String(facilityId) },
        select: { name: true, shortName: true }
      });
      if (fac) {
        folderName = sanitizeFolderName(fac.shortName || fac.name || String(facilityId));
      } else {
        folderName = sanitizeFolderName(String(facilityId));
      }
    }

    const targetDir = path.join(process.cwd(), 'uploads', 'improvements', folderName);
    if (!fs.existsSync(targetDir)) {
      fs.mkdirSync(targetDir, { recursive: true });
    }

    const uploadedFiles: Array<{
      name: string;
      url: string;
      type: string;
      size: number;
      originalSize: number;
      uploadedAt: string;
    }> = [];

    for (const file of rawFiles) {
      // Multer busboy latin1 -> utf8 düzeltmesi (Türkçe karakterlerin bozulmasını önler)
      let originalName = file.originalname;
      try {
        originalName = Buffer.from(file.originalname, 'latin1').toString('utf8');
      } catch {
        originalName = file.originalname;
      }

      const isImage = file.mimetype.startsWith('image/') || /\.(jpg|jpeg|png|webp|heic|heif|bmp|tiff)$/i.test(originalName);
      const isPdf = file.mimetype === 'application/pdf' || /\.pdf$/i.test(originalName);
      const uniqueSuffix = Date.now() + '-' + Math.round(Math.random() * 1e9);

      if (isImage) {
        // WebP Dönüştürme & Optimize Etme (EXIF otomatik yönlendirme, max 1920px boyut, %82 kalite)
        const targetFilename = `imp-${uniqueSuffix}.webp`;
        const destPath = path.join(targetDir, targetFilename);

        try {
          const processedBuffer = await sharp(file.buffer)
            .rotate() // Mobil kamera yönünü otomatik düzeltir
            .resize({
              width: 1920,
              height: 1920,
              fit: 'inside',
              withoutEnlargement: true
            })
            .webp({ quality: 82, effort: 4 })
            .toBuffer();

          await fs.promises.writeFile(destPath, processedBuffer);

          uploadedFiles.push({
            name: originalName.replace(/\.[^/.]+$/, "") + ".webp",
            url: `/uploads/improvements/${folderName}/${targetFilename}`,
            type: 'image/webp',
            size: processedBuffer.length,
            originalSize: file.size,
            uploadedAt: new Date().toISOString()
          });
        } catch (imgErr) {
          console.error('Sharp error, saving original:', imgErr);
          const ext = path.extname(originalName) || '.jpg';
          const fallbackFilename = `imp-${uniqueSuffix}${ext}`;
          const fallbackPath = path.join(targetDir, fallbackFilename);
          await fs.promises.writeFile(fallbackPath, file.buffer);

          uploadedFiles.push({
            name: originalName,
            url: `/uploads/improvements/${folderName}/${fallbackFilename}`,
            type: file.mimetype,
            size: file.size,
            originalSize: file.size,
            uploadedAt: new Date().toISOString()
          });
        }
      } else {
        // PDF ve Dokümanlar
        const ext = path.extname(originalName) || (isPdf ? '.pdf' : '.bin');
        const docFilename = `imp-doc-${uniqueSuffix}${ext}`;
        const destPath = path.join(targetDir, docFilename);

        await fs.promises.writeFile(destPath, file.buffer);

        uploadedFiles.push({
          name: originalName,
          url: `/uploads/improvements/${folderName}/${docFilename}`,
          type: file.mimetype || (isPdf ? 'application/pdf' : 'application/octet-stream'),
          size: file.size,
          originalSize: file.size,
          uploadedAt: new Date().toISOString()
        });
      }
    }

    res.json({
      success: true,
      files: uploadedFiles,
    });
  } catch (error: any) {
    console.error('Error uploading improvement files:', error);
    res.status(500).json({ success: false, message: error.message || 'Dosya yükleme başarısız oldu.' });
  }
});

// 5. TEKİL KAYIT EKLE (Yeni Kayıt Formu)
router.post('/records', async (req: AuthRequest, res: Response) => {
  try {
    const user = getUser(req);
    const {
      facilityId,
      moduleGroup,
      sheetType,
      location,
      equipment,
      equipmentNo,
      equipmentName,
      finding,
      riskScore,
      assignedTo,
      status,
      actionPlan,
      currentNote,
      auditName,
      category,
      recordDate,
      dueDate,
      applicationType,
      technicalManagerDesc,
      discoveryNotes,
      estimatedBudget,
      actualBudget,
      currency,
      findingPhotos,
      documents,
      periodicReportId,
      standardNoteCode,
    } = req.body;

    if (!facilityId || !finding) {
      return res.status(400).json({ success: false, message: 'Hastane ve Tespit alanları zorunludur.' });
    }

    if (sheetType === 'MERKEZI_DENETIMLER') {
      return res.status(403).json({
        success: false,
        message: 'Merkezi Denetimler kayıtları Entegre Risk ve Güvenlik Denetimi modülünden yayınlandığında otomatik aktarılır; buradan manuel yeni kayıt açılamaz.',
      });
    }

    // Sıradaki rowNo değerini bul
    const lastRecord = await prisma.improvementRecord.findFirst({
      where: { facilityId, sheetType },
      orderBy: { rowNo: 'desc' },
      select: { rowNo: true }
    });
    const nextRowNo = (lastRecord?.rowNo || 0) + 1;

    const finalEquipNo = equipmentNo?.trim() || null;
    const finalEquipName = equipmentName?.trim() || null;
    let finalEquip = equipment?.trim() || null;
    if (!finalEquip && (finalEquipNo || finalEquipName)) {
      finalEquip = [finalEquipNo, finalEquipName].filter(Boolean).join(' - ');
    }

    const validPhotos = Array.isArray(findingPhotos) ? findingPhotos.slice(0, 3) : [];
    const validDocs = Array.isArray(documents) ? documents : [];

    const record = await prisma.improvementRecord.create({
      data: {
        facilityId,
        moduleGroup: getModuleGroup(sheetType, moduleGroup),
        sheetType,
        rowNo: nextRowNo,
        location,
        equipment: finalEquip,
        equipmentNo: finalEquipNo,
        equipmentName: finalEquipName,
        finding,
        riskScore: normalizeRiskScore(riskScore),
        assignedTo,
        status: status || 'Başlamadı',
        actionPlan,
        currentNote,
        auditName,
        category,
        recordDate: recordDate ? new Date(recordDate) : null,
        dueDate: dueDate ? new Date(dueDate) : null,
        applicationType,
        technicalManagerDesc: technicalManagerDesc || null,
        discoveryNotes: discoveryNotes || null,
        estimatedBudget: parseBudget(estimatedBudget),
        actualBudget: parseBudget(actualBudget),
        currency: currency || 'TRY',
        findingPhotos: validPhotos as any,
        documents: validDocs as any,
        periodicReportId: periodicReportId || null,
        standardNoteCode: standardNoteCode || null,
        createdBy: user.username,
      },
      include: {
        facility: {
          select: { id: true, name: true, shortName: true }
        }
      }
    });

    // İlk not girilmişse tarihçeye ekle
    if (currentNote) {
      await prisma.improvementRecordHistory.create({
        data: {
          recordId: record.id,
          newNote: currentNote,
          newStatus: record.status,
          changedBy: user.username,
          changedByName: user.fullName || user.username,
        }
      });
    }

    res.json({ success: true, data: record });
  } catch (error: any) {
    console.error('Error creating improvement record:', error);
    res.status(500).json({ success: false, message: error.message });
  }
});

async function getUserFullNamesMap(usernames: (string | null | undefined)[]) {
  const cleanList = Array.from(new Set(usernames.filter(Boolean) as string[]));
  if (cleanList.length === 0) return new Map<string, string>();

  try {
    const users = await prisma.user.findMany({
      where: { username: { in: cleanList } },
      select: { username: true, fullName: true }
    });
    const map = new Map<string, string>();
    users.forEach(u => {
      if (u.fullName && u.fullName.trim()) {
        map.set(u.username, u.fullName.trim());
      }
    });
    return map;
  } catch (err) {
    console.error('Error fetching user full names map:', err);
    return new Map<string, string>();
  }
}

function formatHistoryItem(h: any, userMap?: any) {
  let photos: any[] = [];
  let documents: any[] = [];
  let stepType: string | null = h.stepType || null;
  let stepTitle: string | null = h.stepTitle || null;
  let stepFields: Record<string, any> | null = null;
  let changes: string[] = [];

  if (Array.isArray(h.evidencePhotos)) {
    h.evidencePhotos.forEach((item: any) => {
      if (item.type?.includes('pdf') || item.name?.toLowerCase().endsWith('.pdf') || item.isDocument) {
        documents.push(item);
      } else {
        photos.push(item);
      }
    });
  } else if (h.evidencePhotos && typeof h.evidencePhotos === 'object') {
    const raw = h.evidencePhotos as any;
    photos = Array.isArray(raw.photos) ? raw.photos : [];
    documents = Array.isArray(raw.documents) ? raw.documents : [];
    stepType = h.stepType || raw.stepType || null;
    stepTitle = h.stepTitle || raw.stepTitle || null;
    stepFields = raw.stepFields || null;
    if (Array.isArray(raw.changes)) {
      changes = raw.changes;
    }
  }

  const hasUserMap = userMap && typeof userMap.get === 'function';
  const resolvedName = (hasUserMap && h.changedBy ? userMap.get(h.changedBy) : null) || h.changedByName || h.changedBy;

  let finalStepTitle = stepTitle;
  if (!finalStepTitle) {
    if (stepType === 'DUZENLEME') {
      finalStepTitle = 'Bulgu ve Aksiyon Bilgileri Güncellendi';
    } else if (stepType === 'DURUM_DEGISIKLIGI') {
      finalStepTitle = 'Durum Güncellendi';
    } else if (stepType === 'KESIF_NOTU') {
      finalStepTitle = 'Saha Keşif Notu Kaydı';
    } else if (stepType === 'DOGRULAMA') {
      finalStepTitle = 'Doğrulama Kontrolü';
    } else {
      finalStepTitle = 'Aksiyon Adımı';
    }
  }

  const mergedStepFields: Record<string, any> = { ...(stepFields || {}) };
  if (changes.length > 0 && !mergedStepFields.changes) {
    mergedStepFields.changes = changes;
  }

  return {
    ...h,
    changedByName: resolvedName,
    progress: h.progress !== undefined ? h.progress : null,
    progressAdded: h.progressAdded !== undefined ? h.progressAdded : null,
    evidencePhotos: photos,
    documents,
    stepType,
    stepTitle: finalStepTitle,
    stepFields: Object.keys(mergedStepFields).length > 0 ? mergedStepFields : null,
  };
}

const VERIFICATION_SETTING_KEY = 'verification_authorized_users';

const VERIFICATION_RESULT_LABELS: Record<string, string> = {
  DOGRULANDI: 'Doğrulandı (Uygun)',
  KISMI: 'Kısmen Doğrulandı (Eksik Var)',
  RED: 'Uygun Değil (Tekrar Aksiyon Gerekli)',
};

async function getAuthorizedVerifierUsernames(): Promise<string[]> {
  try {
    const setting = await prisma.improvementSetting.findUnique({
      where: { key: VERIFICATION_SETTING_KEY }
    });
    if (setting?.value && Array.isArray(setting.value)) {
      return (setting.value as any[]).map(v => String(v || '').trim()).filter(Boolean);
    }
    return [];
  } catch (err) {
    console.error('Error fetching authorized verifier usernames:', err);
    return [];
  }
}

async function canUserVerify(req: AuthRequest): Promise<boolean> {
  const user = getUser(req);
  if (!user) return false;
  if (user.isAdmin || user.roles?.includes('admin')) {
    return true;
  }
  const authorized = await getAuthorizedVerifierUsernames();
  return authorized.includes(user.username);
}

async function buildFormattedRecordDetail(id: string, req: AuthRequest): Promise<any> {
  const record = await prisma.improvementRecord.findUnique({
    where: { id },
    include: {
      facility: {
        select: { id: true, name: true, shortName: true, city: true }
      },
      histories: {
        orderBy: { createdAt: 'desc' }
      },
      verifications: {
        orderBy: [{ verificationDate: 'desc' }, { createdAt: 'desc' }]
      }
    }
  });

  if (!record) return null;

  const [userMap, canVerify] = await Promise.all([
    getUserFullNamesMap([
      record.createdBy,
      record.updatedBy,
      record.verifiedBy,
      ...record.histories.map(h => h.changedBy),
      ...record.verifications.map(v => v.verifiedBy)
    ]),
    canUserVerify(req)
  ]);

  return {
    ...record,
    createdByName: (record.createdBy && userMap.get(record.createdBy)) || record.createdBy || null,
    updatedByName: (record.updatedBy && userMap.get(record.updatedBy)) || record.updatedBy || null,
    verifiedByName: (record.verifiedBy && userMap.get(record.verifiedBy)) || record.verifiedBy || null,
    canVerify,
    histories: record.histories.map(h => formatHistoryItem(h, userMap)),
    verifications: record.verifications.map(v => ({
      ...v,
      verifiedByName: (v.verifiedBy && userMap.get(v.verifiedBy)) || v.verifiedByName || v.verifiedBy,
      checkedActions: Array.isArray(v.checkedActions) ? v.checkedActions : [],
      photos: Array.isArray(v.photos) ? v.photos : [],
      documents: Array.isArray(v.documents) ? v.documents : [],
    }))
  };
}

// 5.5 TEK BİR KAYDIN DETAYINI GETİR (Dinamik Detay Sayfası & Geçmiş Tarihçesi İçin)
router.get('/records/:id', async (req: AuthRequest, res: Response) => {
  try {
    const { id } = req.params;
    const formattedRecord = await buildFormattedRecordDetail(id, req);

    if (!formattedRecord) {
      return res.status(404).json({ success: false, message: 'Kayıt bulunamadı.' });
    }

    res.json({ success: true, data: formattedRecord });
  } catch (error: any) {
    console.error('Error fetching improvement record detail:', error);
    res.status(500).json({ success: false, message: error.message });
  }
});

// 6. TÜM ALANLARI GÜNCELLE (Düzenle Formu)
router.put('/records/:id', async (req: AuthRequest, res: Response) => {
  try {
    const user = getUser(req);
    const { id } = req.params;
    const {
      location,
      equipment,
      equipmentNo,
      equipmentName,
      finding,
      riskScore,
      assignedTo,
      status,
      actionPlan,
      currentNote,
      auditName,
      category,
      recordDate,
      dueDate,
      applicationType,
      technicalManagerDesc,
      discoveryNotes,
      estimatedBudget,
      actualBudget,
      currency,
      findingPhotos,
      documents,
      periodicReportId,
      standardNoteCode,
    } = req.body;

    const existing = await prisma.improvementRecord.findUnique({
      where: { id }
    });

    if (!existing) {
      return res.status(404).json({ success: false, message: 'Kayıt bulunamadı.' });
    }

    if (existing.sourceModule === 'IRSC_AUDIT' || existing.sheetType === 'MERKEZI_DENETIMLER') {
      return res.status(403).json({
        success: false,
        message: 'Merkezi Denetim modülünden aktarılan kayıtlar buradan silinemez.',
      });
    }

    const isAuditSynced = existing.sourceModule === 'IRSC_AUDIT';

    const finalEquipNo = equipmentNo !== undefined ? (equipmentNo?.trim() || null) : existing.equipmentNo;
    const finalEquipName = equipmentName !== undefined ? (equipmentName?.trim() || null) : existing.equipmentName;
    let finalEquip = equipment !== undefined ? (equipment?.trim() || null) : existing.equipment;
    if (!finalEquip && (finalEquipNo || finalEquipName)) {
      finalEquip = [finalEquipNo, finalEquipName].filter(Boolean).join(' - ');
    }

    const validPhotos = isAuditSynced
      ? ((existing.findingPhotos as any) ?? [])
      : (findingPhotos !== undefined
        ? (Array.isArray(findingPhotos) ? findingPhotos.slice(0, 3) : [])
        : ((existing.findingPhotos as any) ?? []));
    const validDocs = documents !== undefined
      ? (Array.isArray(documents) ? documents : [])
      : ((existing.documents as any) ?? []);

    let finalProgress = existing.progress || 0;
    if (req.body.progress !== undefined && req.body.progress !== null) {
      finalProgress = Math.min(100, Math.max(0, Number(req.body.progress)));
    } else if (status === 'Tamamlandı') {
      finalProgress = 100;
    } else if (status === 'Başlamadı') {
      finalProgress = 0;
    }

    // Merkezi Denetim (IRSC_AUDIT) kayıtlarında renovation-report'tan gelen temel bulgu alanları kilitlidir
    const safeLocation = isAuditSynced ? existing.location : location;
    const safeFinding = isAuditSynced ? existing.finding : finding;
    const safeRiskScore = isAuditSynced ? existing.riskScore : riskScore;
    const safeActionPlan = isAuditSynced ? existing.actionPlan : actionPlan;
    const safeAuditName = isAuditSynced ? existing.auditName : auditName;
    const safeCategory = isAuditSynced ? existing.category : category;
    const safeRecordDate = isAuditSynced
      ? existing.recordDate
      : (recordDate ? new Date(recordDate) : null);

    const updated = await prisma.improvementRecord.update({
      where: { id },
      data: {
        location: safeLocation,
        equipment: finalEquip,
        equipmentNo: finalEquipNo,
        equipmentName: finalEquipName,
        finding: safeFinding,
        riskScore: safeRiskScore,
        assignedTo,
        status,
        progress: finalProgress,
        actionPlan: safeActionPlan,
        currentNote,
        auditName: safeAuditName,
        category: safeCategory,
        recordDate: safeRecordDate,
        dueDate: dueDate ? new Date(dueDate) : null,
        applicationType,
        technicalManagerDesc: technicalManagerDesc !== undefined ? (technicalManagerDesc || null) : existing.technicalManagerDesc,
        discoveryNotes: discoveryNotes !== undefined ? (discoveryNotes || null) : existing.discoveryNotes,
        estimatedBudget: estimatedBudget !== undefined ? parseBudget(estimatedBudget) : existing.estimatedBudget,
        actualBudget: actualBudget !== undefined ? parseBudget(actualBudget) : existing.actualBudget,
        currency: currency !== undefined ? (currency || 'TRY') : (existing.currency || 'TRY'),
        findingPhotos: validPhotos as any,
        documents: validDocs as any,
        periodicReportId: periodicReportId !== undefined ? (periodicReportId || null) : existing.periodicReportId,
        standardNoteCode: standardNoteCode !== undefined ? (standardNoteCode || null) : existing.standardNoteCode,
        updatedBy: user.username,
      },
      include: {
        facility: {
          select: { id: true, name: true, shortName: true }
        }
      }
    });

    // Tüm alanlardaki değişiklikleri tespit et ve detaylı denetim izi (log) oluştur
    const changeLogs: string[] = [];
    if (status && status !== existing.status) {
      changeLogs.push(`Durum: "${existing.status}" → "${status}"`);
    }
    if (finalProgress !== existing.progress) {
      changeLogs.push(`İlerleme: %${existing.progress || 0} → %${finalProgress}`);
    }
    if (assignedTo !== undefined && assignedTo !== existing.assignedTo) {
      changeLogs.push(`Sorumlu: "${existing.assignedTo || 'Atanmamış'}" → "${assignedTo || 'Atanmamış'}"`);
    }
    const reqDueStr = dueDate ? new Date(dueDate).toLocaleDateString('tr-TR') : '';
    const existDueStr = existing.dueDate ? new Date(existing.dueDate).toLocaleDateString('tr-TR') : '';
    if (dueDate !== undefined && reqDueStr !== existDueStr) {
      changeLogs.push(`Termin Tarihi: "${existDueStr || 'Yok'}" → "${reqDueStr || 'Yok'}"`);
    }
    if (discoveryNotes !== undefined && (discoveryNotes || null) !== existing.discoveryNotes) {
      changeLogs.push(existing.discoveryNotes ? 'Saha keşif notu güncellendi' : 'Saha keşif notu eklendi');
    }
    if (technicalManagerDesc !== undefined && (technicalManagerDesc || null) !== existing.technicalManagerDesc) {
      changeLogs.push(existing.technicalManagerDesc ? 'Teknik müdür değerlendirmesi güncellendi' : 'Teknik müdür değerlendirmesi eklendi');
    }
    if (actionPlan !== undefined && (actionPlan || null) !== existing.actionPlan) {
      changeLogs.push(existing.actionPlan ? 'İş planı güncellendi' : 'İş planı eklendi');
    }
    if (currentNote !== undefined && (currentNote || null) !== existing.currentNote) {
      changeLogs.push('Aksiyon açıklaması güncellendi');
    }
    if (location !== undefined && (location || null) !== existing.location) {
      changeLogs.push(`Mahal: "${existing.location || '-'}" → "${location || '-'}"`);
    }
    if (riskScore !== undefined && (riskScore || null) !== existing.riskScore) {
      changeLogs.push(`Risk Skoru: "${existing.riskScore || '-'}" → "${riskScore || '-'}"`);
    }
    if (finding !== undefined && (finding || null) !== existing.finding) {
      changeLogs.push('Tespit metni güncellendi');
    }

    if (changeLogs.length > 0 || (currentNote && currentNote !== existing.currentNote)) {
      const summaryNote = currentNote && currentNote !== existing.currentNote
        ? (changeLogs.length > 0 ? `${currentNote}\n\n[Yapılan Düzenlemeler]: ${changeLogs.join(' • ')}` : currentNote)
        : `Bulgu ve aksiyon bilgileri güncellendi: ${changeLogs.join(' • ')}`;

      await prisma.improvementRecordHistory.create({
        data: {
          recordId: id,
          previousNote: existing.currentNote,
          newNote: summaryNote,
          previousStatus: existing.status,
          newStatus: status || existing.status,
          progress: finalProgress,
          stepType: 'DUZENLEME',
          stepTitle: 'Bulgu ve Aksiyon Bilgileri Güncellendi',
          evidencePhotos: {
            stepType: 'DUZENLEME',
            stepTitle: 'Bulgu ve Aksiyon Bilgileri Güncellendi',
            changes: changeLogs,
          },
          changedBy: user.username,
          changedByName: user.fullName || user.username,
        }
      });
    }

    await syncImprovementHistoryToAuditFinding(id);

    res.json({ success: true, data: updated });
  } catch (error: any) {
    console.error('Error updating improvement record:', error);
    res.status(500).json({ success: false, message: error.message });
  }
});

// 6.1 HIZLI DURUM GÜNCELLEME (Tek tıkla Başlamadı, Devam Ediyor, Tamamlandı, İptal)
router.patch('/records/:id/status', async (req: AuthRequest, res: Response) => {
  try {
    const user = getUser(req);
    const { id } = req.params;
    const { status, note } = req.body;

    if (!status) {
      return res.status(400).json({ success: false, message: 'Durum zorunludur.' });
    }

    const existing = await prisma.improvementRecord.findUnique({
      where: { id }
    });

    if (!existing) {
      return res.status(404).json({ success: false, message: 'Kayıt bulunamadı.' });
    }

    const newProg = status === 'Tamamlandı' ? 100 : (status === 'Başlamadı' ? 0 : (existing.progress || 10));
    const updated = await prisma.improvementRecord.update({
      where: { id },
      data: {
        status,
        progress: newProg,
        updatedBy: user.username,
      },
      include: {
        facility: {
          select: { id: true, name: true, shortName: true }
        }
      }
    });

    // Durum değişmişse işlem geçmişine (log) ekle
    if (existing.status !== status) {
      const statusNote = note || `Durum hızlı kontrol ile "${existing.status}" seviyesinden "${status}" seviyesine getirildi.`;
      await prisma.improvementRecordHistory.create({
        data: {
          recordId: id,
          previousStatus: existing.status,
          newStatus: status,
          previousNote: existing.currentNote,
          newNote: statusNote,
          progress: newProg,
          stepType: 'DURUM_DEGISIKLIGI',
          stepTitle: 'Durum Değişikliği',
          evidencePhotos: {
            stepType: 'DURUM_DEGISIKLIGI',
            stepTitle: 'Durum Değişikliği',
            changes: [`Durum: "${existing.status}" → "${status}"`],
          },
          changedBy: user.username,
          changedByName: user.fullName || user.username,
        }
      });
    }

    await syncImprovementHistoryToAuditFinding(id);

    res.json({ success: true, data: updated });
  } catch (error: any) {
    console.error('Error updating status:', error);
    res.status(500).json({ success: false, message: error.message });
  }
});

// 6.2 SAHA KEŞİF NOTU GÜNCELLE (Doğrudan Aksiyon Bölümünden Hızlı Giriş)
router.patch('/records/:id/discovery-notes', async (req: AuthRequest, res: Response) => {
  try {
    const user = getUser(req);
    const { id } = req.params;
    const { discoveryNotes } = req.body;

    const existing = await prisma.improvementRecord.findUnique({
      where: { id }
    });

    if (!existing) {
      return res.status(404).json({ success: false, message: 'Kayıt bulunamadı.' });
    }

    const cleanNotes = discoveryNotes ? String(discoveryNotes).trim() : null;
    const updated = await prisma.improvementRecord.update({
      where: { id },
      data: {
        discoveryNotes: cleanNotes,
        updatedBy: user.username,
      },
      include: {
        facility: {
          select: { id: true, name: true, shortName: true }
        }
      }
    });

    const isAdd = !existing.discoveryNotes && cleanNotes;
    const isRemove = existing.discoveryNotes && !cleanNotes;
    const actionDesc = isAdd
      ? 'Saha keşif notu eklendi'
      : isRemove
        ? 'Saha keşif notu silindi'
        : 'Saha keşif notu güncellendi';

    const historyNote = cleanNotes
      ? `${actionDesc}: "${cleanNotes}"`
      : actionDesc;

    await prisma.improvementRecordHistory.create({
      data: {
        recordId: id,
        previousNote: existing.currentNote,
        newNote: historyNote,
        previousStatus: existing.status,
        newStatus: existing.status,
        progress: existing.progress,
        stepType: 'KESIF_NOTU',
        stepTitle: 'Saha Keşif Notu Kaydı',
        evidencePhotos: {
          stepType: 'KESIF_NOTU',
          stepTitle: 'Saha Keşif Notu Kaydı',
          changes: [actionDesc],
        },
        changedBy: user.username,
        changedByName: user.fullName || user.username,
      }
    });

    res.json({ success: true, data: updated, message: 'Saha keşif notu başarıyla kaydedildi.' });
  } catch (error: any) {
    console.error('Error updating discovery notes:', error);
    res.status(500).json({ success: false, message: error.message });
  }
});

// 7. HIZLI AKSİYON GİR ("Aksiyon Gir" Penceresi - Kademeli Yüzdelik İlerleme Sistemi)
router.patch('/records/:id/action-note', async (req: AuthRequest, res: Response) => {
  try {
    const user = getUser(req);
    const { id } = req.params;
    const {
      currentNote,
      status,
      actionPlan,
      dueDate,
      recordDate,
      evidencePhotos,
      documents,
      stepType,
      stepTitle,
      stepFields,
      progress,
      progressAdded
    } = req.body;

    const existing = await prisma.improvementRecord.findUnique({
      where: { id }
    });

    if (!existing) {
      return res.status(404).json({ success: false, message: 'Kayıt bulunamadı.' });
    }

    const currentProg = existing.progress || 0;
    let newStatus = status || existing.status;
    let newProgress = currentProg;
    let actualAdded = 0;

    // Kademeli İlerleme Mantığı:
    // 1. Giderim & Test Tamamlandı seçilirse diğer seçilenler kalan % eklenerek %100 olmalı.
    if (newStatus === 'Tamamlandı' || stepType === 'TAMAMLANDI') {
      newStatus = 'Tamamlandı';
      newProgress = 100;
      actualAdded = Math.max(0, 100 - currentProg);
    } else if (newStatus === 'Başlamadı') {
      newProgress = 0;
      actualAdded = 0;
    } else {
      // Devam Ediyor durumunda
      if (progress !== undefined && progress !== null) {
        newProgress = Math.min(99, Math.max(0, Number(progress)));
        actualAdded = progressAdded !== undefined ? Number(progressAdded) : Math.max(0, newProgress - currentProg);
      } else {
        // İlgili şablonun ağırlığını bul
        let weight = 10;
        if (progressAdded !== undefined && progressAdded !== null) {
          weight = Number(progressAdded);
        } else if (stepType) {
          const tpl = DEFAULT_ACTION_TEMPLATES.find(t => t.id === stepType);
          if (tpl && tpl.progressWeight !== undefined) {
            weight = tpl.progressWeight;
          }
        }
        actualAdded = Math.max(0, weight);
        newProgress = Math.min(99, currentProg + actualAdded);
      }

      if (newStatus === 'Başlamadı' && newProgress > 0) {
        newStatus = 'Devam Ediyor';
      }
    }

    const updateData: any = {
      currentNote,
      status: newStatus,
      progress: newProgress,
      updatedBy: user.username,
    };

    if (actionPlan !== undefined) {
      updateData.actionPlan = actionPlan;
    }
    if (dueDate !== undefined) {
      updateData.dueDate = dueDate ? new Date(dueDate) : null;
    }
    if (recordDate !== undefined) {
      updateData.recordDate = recordDate ? new Date(recordDate) : null;
    }

    // Dokümanlar geldiyse ana kaydın documents alanına da ekle
    if (Array.isArray(documents) && documents.length > 0) {
      const existingDocs: any[] = Array.isArray(existing.documents) ? (existing.documents as any[]) : [];
      const mergedDocs = [...existingDocs];
      documents.forEach(d => {
        if (!mergedDocs.some(m => m.url === d.url)) {
          mergedDocs.push(d);
        }
      });
      updateData.documents = mergedDocs;
    }

    const updated = await prisma.improvementRecord.update({
      where: { id },
      data: updateData,
    });

    const validEvidence = Array.isArray(evidencePhotos) ? evidencePhotos.slice(0, 3) : [];
    const validDocs = Array.isArray(documents) ? documents : [];

    const historyPayload = {
      photos: validEvidence,
      documents: validDocs,
      stepType: stepType || null,
      stepTitle: stepTitle || null,
      stepFields: stepFields || null,
    };

    await prisma.improvementRecordHistory.create({
      data: {
        recordId: id,
        previousNote: existing.currentNote,
        newNote: currentNote || '',
        previousStatus: existing.status,
        newStatus: newStatus,
        progress: newProgress,
        progressAdded: actualAdded,
        stepType: stepType || null,
        stepTitle: stepTitle || null,
        evidencePhotos: historyPayload,
        changedBy: user.username,
        changedByName: user.fullName || user.username,
      }
    });

    await syncImprovementHistoryToAuditFinding(id);

    res.json({ success: true, data: updated });
  } catch (error: any) {
    console.error('Error adding action note:', error);
    res.status(500).json({ success: false, message: error.message });
  }
});

const isImprovementAdmin = (req: AuthRequest): boolean => {
  const user = getUser(req);
  return !!(
    user.isAdmin ||
    user.isManagement ||
    user.roles?.includes('admin') ||
    user.roles?.includes('management')
  );
};

// 7.1 TOPLU AKSİYON GİRİŞİ (Yalnızca Yöneticiler — 200+ kayda tek seferde aksiyon işleme)
router.post('/records/bulk-action-note', async (req: AuthRequest, res: Response) => {
  try {
    if (!isImprovementAdmin(req)) {
      return res.status(403).json({
        success: false,
        message: 'Toplu aksiyon girişi yetkisi sadece yöneticilere aittir.',
      });
    }

    const user = getUser(req);
    const {
      ids,
      currentNote,
      status,
      actionPlan,
      dueDate,
      evidencePhotos,
      documents,
      stepType,
      stepTitle,
      stepFields,
      progress,
    } = req.body;

    if (!Array.isArray(ids) || ids.length === 0) {
      return res.status(400).json({ success: false, message: 'En az bir kayıt seçilmelidir.' });
    }

    const uniqueIds = Array.from(new Set(ids.map((x: any) => String(x || '').trim()).filter(Boolean)));
    if (uniqueIds.length === 0) {
      return res.status(400).json({ success: false, message: 'Geçerli kayıt kimliği bulunamadı.' });
    }

    const validEvidence = Array.isArray(evidencePhotos) ? evidencePhotos.slice(0, 3) : [];
    const validDocs = Array.isArray(documents) ? documents : [];
    const cleanNote = typeof currentNote === 'string' ? currentNote.trim() : '';
    const cleanActionPlan = typeof actionPlan === 'string' && actionPlan.trim() ? actionPlan.trim() : undefined;
    const parsedDueDate = dueDate ? new Date(dueDate) : undefined;
    const hasValidDueDate = Boolean(parsedDueDate && !Number.isNaN(parsedDueDate.getTime()));

    if (!cleanNote && !cleanActionPlan && validEvidence.length === 0 && validDocs.length === 0 && !status) {
      return res.status(400).json({
        success: false,
        message: 'Lütfen bir aksiyon açıklaması, durum, iş planı veya kanıt ekleyin.',
      });
    }

    const existingRecords = await prisma.improvementRecord.findMany({
      where: { id: { in: uniqueIds } },
    });

    if (existingRecords.length === 0) {
      return res.status(404).json({ success: false, message: 'Seçilen kayıtlar bulunamadı.' });
    }

    const historyPayload = {
      photos: validEvidence,
      documents: validDocs,
      stepType: stepType || null,
      stepTitle: stepTitle || 'Toplu Aksiyon Girişi',
      stepFields: stepFields || null,
      isBulk: true,
    };

    // 50'şerli paketler halinde hızlı ve güvenli güncelleme
    const BATCH_SIZE = 50;
    let updatedCount = 0;

    for (let i = 0; i < existingRecords.length; i += BATCH_SIZE) {
      const chunk = existingRecords.slice(i, i + BATCH_SIZE);

      await prisma.$transaction(async (tx) => {
        for (const existing of chunk) {
          const currentProg = existing.progress || 0;
          let newStatus = status || existing.status || 'Devam Ediyor';
          let newProgress = currentProg;
          let actualAdded = 0;

          if (newStatus === 'Tamamlandı' || stepType === 'TAMAMLANDI') {
            newStatus = 'Tamamlandı';
            newProgress = 100;
            actualAdded = Math.max(0, 100 - currentProg);
          } else if (newStatus === 'Başlamadı') {
            newProgress = 0;
            actualAdded = 0;
          } else if (newStatus === 'İptal Edildi') {
            newProgress = currentProg;
            actualAdded = 0;
          } else {
            if (progress !== undefined && progress !== null && !Number.isNaN(Number(progress))) {
              newProgress = Math.min(99, Math.max(0, Number(progress)));
              actualAdded = Math.max(0, newProgress - currentProg);
            } else {
              const tpl = stepType ? DEFAULT_ACTION_TEMPLATES.find((t) => t.id === stepType) : undefined;
              const weight = tpl?.progressWeight ?? 10;
              actualAdded = Math.max(0, weight);
              newProgress = Math.min(99, currentProg + actualAdded);
            }
          }

          const updateData: any = {
            status: newStatus,
            progress: newProgress,
            updatedBy: user.username,
          };

          if (cleanNote) {
            updateData.currentNote = cleanNote;
          }
          if (cleanActionPlan !== undefined) {
            updateData.actionPlan = cleanActionPlan;
          }
          if (hasValidDueDate && parsedDueDate) {
            updateData.dueDate = parsedDueDate;
          }

          if (validDocs.length > 0) {
            const existingDocs: any[] = Array.isArray(existing.documents) ? (existing.documents as any[]) : [];
            const mergedDocs = [...existingDocs];
            validDocs.forEach((d: any) => {
              if (d?.url && !mergedDocs.some((m) => m.url === d.url)) {
                mergedDocs.push(d);
              }
            });
            updateData.documents = mergedDocs;
          }

          await tx.improvementRecord.update({
            where: { id: existing.id },
            data: updateData,
          });

          await tx.improvementRecordHistory.create({
            data: {
              recordId: existing.id,
              previousNote: existing.currentNote,
              newNote: cleanNote || `[Toplu Aksiyon] Durum: ${newStatus} (%${newProgress})`,
              previousStatus: existing.status,
              newStatus,
              progress: newProgress,
              progressAdded: actualAdded,
              stepType: stepType || 'TOPLU_AKSIYON',
              stepTitle: stepTitle ? `${stepTitle} (Toplu)` : 'Toplu Aksiyon Girişi',
              evidencePhotos: historyPayload,
              changedBy: user.username,
              changedByName: user.fullName || user.username,
            },
          });

          updatedCount++;
        }
      });
    }

    // Merkezi Denetim (IRSC_AUDIT) kaynaklı kayıtların aksiyonlarını ilgili denetim bulgularına da yansıt
    const auditLinkedRecords = existingRecords.filter(
      (r) => r.sourceModule === 'IRSC_AUDIT' && r.sourceFindingId
    );
    for (const r of auditLinkedRecords) {
      await syncImprovementHistoryToAuditFinding(r.id);
    }

    res.json({
      success: true,
      updatedCount,
      message: `${updatedCount} kayda toplu aksiyon başarıyla işlendi.`,
    });
  } catch (error: any) {
    console.error('Error during bulk action note:', error);
    res.status(500).json({ success: false, message: error.message || 'Toplu aksiyon kaydedilemedi.' });
  }
});

// 8. TEKİL KAYIT SİL VE SIRA NUMARALARINI GÜNCELLE (Yalnızca Yöneticiler)
router.delete('/records/:id', async (req: AuthRequest, res: Response) => {
  try {
    if (!isImprovementAdmin(req)) {
      return res.status(403).json({ success: false, message: 'Kayıt silme yetkisi sadece yöneticilere aittir.' });
    }

    const { id } = req.params;

    const existing = await prisma.improvementRecord.findUnique({
      where: { id }
    });

    if (!existing) {
      return res.status(404).json({ success: false, message: 'Kayıt bulunamadı.' });
    }

    if (existing.sourceModule === 'IRSC_AUDIT' || existing.sheetType === 'MERKEZI_DENETIMLER') {
      return res.status(403).json({
        success: false,
        message: 'Merkezi Denetim modülünden aktarılan kayıtlar buradan silinemez.',
      });
    }

    const { facilityId, sheetType, rowNo } = existing;

    await prisma.$transaction(async (tx) => {
      // 1. Kaydı sil
      await tx.improvementRecord.delete({
        where: { id }
      });

      // 2. Eğer silinen kaydın sıra numarası varsa, kendisinden sonraki kayıtların numarasını 1 azaltarak zinciri düzelt
      if (typeof rowNo === 'number' && rowNo > 0) {
        await tx.improvementRecord.updateMany({
          where: {
            facilityId,
            sheetType,
            rowNo: { gt: rowNo }
          },
          data: {
            rowNo: { decrement: 1 }
          }
        });
      }
    });

    res.json({ success: true, message: 'Kayıt silindi ve sıra numaraları güncellendi.' });
  } catch (error: any) {
    console.error('Error deleting improvement record:', error);
    res.status(500).json({ success: false, message: error.message });
  }
});

// 8.1 TOPLU KAYIT SİL VE SIRA NUMARALARINI GÜNCELLE (Yalnızca Yöneticiler)
router.post('/records/bulk-delete', async (req: AuthRequest, res: Response) => {
  try {
    if (!isImprovementAdmin(req)) {
      return res.status(403).json({ success: false, message: 'Toplu silme yetkisi sadece yöneticilere aittir.' });
    }

    const { ids, confirmUsername } = req.body as { ids?: string[]; confirmUsername?: string };
    if (!confirmUsername || confirmUsername.trim().toLowerCase() !== req.user?.username?.trim().toLowerCase()) {
      return res.status(400).json({ success: false, message: 'Toplu silme onayı için kullanıcı adınızı doğru girmelisiniz.' });
    }

    if (!Array.isArray(ids) || ids.length === 0) {
      return res.status(400).json({ success: false, message: 'Silinecek en az bir kayıt seçilmelidir.' });
    }

    const uniqueIds = Array.from(new Set(ids.map((id) => String(id).trim()).filter(Boolean)));
    if (uniqueIds.length === 0) {
      return res.status(400).json({ success: false, message: 'Geçerli kayıt seçilmedi.' });
    }

    const deletedCount = await prisma.$transaction(async (tx) => {
      const toDelete = await tx.improvementRecord.findMany({
        where: {
          id: { in: uniqueIds },
          sheetType: { not: 'MERKEZI_DENETIMLER' },
          OR: [{ sourceModule: null }, { sourceModule: { not: 'IRSC_AUDIT' } }],
        },
        select: { id: true, facilityId: true, sheetType: true },
      });

      if (toDelete.length === 0) {
        return 0;
      }

      const deleteRes = await tx.improvementRecord.deleteMany({
        where: { id: { in: toDelete.map((r) => r.id) } },
      });

      // Etkilenen her (facilityId, sheetType) grubu için sıra numaralarını yeniden düzenle
      const touchedGroups = new Set(toDelete.map((r) => `${r.facilityId}::${r.sheetType}`));
      for (const groupKey of touchedGroups) {
        const [facId, sType] = groupKey.split('::');
        const remaining = await tx.improvementRecord.findMany({
          where: { facilityId: facId, sheetType: sType, isArchived: false },
          orderBy: [{ rowNo: 'asc' }, { createdAt: 'asc' }],
          select: { id: true, rowNo: true },
        });

        for (let i = 0; i < remaining.length; i++) {
          const expectedNo = i + 1;
          if (remaining[i].rowNo !== expectedNo) {
            await tx.improvementRecord.update({
              where: { id: remaining[i].id },
              data: { rowNo: expectedNo },
            });
          }
        }
      }

      return deleteRes.count;
    });

    res.json({
      success: true,
      deletedCount,
      message: `${deletedCount} adet kayıt silindi ve sıra numaraları güncellendi.`,
    });
  } catch (error: any) {
    console.error('Error bulk deleting improvement records:', error);
    res.status(500).json({ success: false, message: error.message });
  }
});

// 9. GEÇMİŞ (Audit Log)
router.get('/records/:id/history', async (req: AuthRequest, res: Response) => {
  try {
    const { id } = req.params;
    const histories = await prisma.improvementRecordHistory.findMany({
      where: { recordId: id },
      orderBy: { createdAt: 'desc' }
    });

    const userMap = await getUserFullNamesMap(histories.map(h => h.changedBy));

    res.json({ success: true, data: histories.map(h => formatHistoryItem(h, userMap)) });
  } catch (error: any) {
    console.error('Error fetching record history:', error);
    res.status(500).json({ success: false, message: error.message });
  }
});

// 9.1 AKSİYON ADIMINI / GEÇMİŞİ DÜZENLE (Edit Action History Step)
router.put('/records/:recordId/history/:historyId', async (req: AuthRequest, res: Response) => {
  try {
    const user = getUser(req);
    const { recordId, historyId } = req.params;
    const {
      newNote,
      stepTitle,
      stepType,
      newStatus,
      progress,
      progressAdded,
      stepFields,
      evidencePhotos,
      documents,
      createdAt
    } = req.body;

    const existingHistory = await prisma.improvementRecordHistory.findUnique({
      where: { id: historyId }
    });

    if (!existingHistory || existingHistory.recordId !== recordId) {
      return res.status(404).json({ success: false, message: 'Aksiyon geçmiş kaydı bulunamadı.' });
    }

    const currentPhotos = (existingHistory.evidencePhotos as any) || {};
    const validPhotos = Array.isArray(evidencePhotos) ? evidencePhotos : (Array.isArray(currentPhotos.photos) ? currentPhotos.photos : []);
    const validDocs = Array.isArray(documents) ? documents : (Array.isArray(currentPhotos.documents) ? currentPhotos.documents : []);
    const updatedPayload = {
      photos: validPhotos,
      documents: validDocs,
      stepType: stepType !== undefined ? stepType : (existingHistory.stepType || currentPhotos.stepType || null),
      stepTitle: stepTitle !== undefined ? stepTitle : (existingHistory.stepTitle || currentPhotos.stepTitle || null),
      stepFields: stepFields !== undefined ? stepFields : (currentPhotos.stepFields || null),
    };

    const updateHistoryData: any = {
      evidencePhotos: updatedPayload,
    };

    if (newNote !== undefined) updateHistoryData.newNote = String(newNote).trim();
    if (stepTitle !== undefined) updateHistoryData.stepTitle = stepTitle ? String(stepTitle).trim() : null;
    if (stepType !== undefined) updateHistoryData.stepType = stepType ? String(stepType).trim() : null;
    if (newStatus !== undefined) updateHistoryData.newStatus = String(newStatus).trim();
    if (progress !== undefined) updateHistoryData.progress = Number(progress);
    if (progressAdded !== undefined) updateHistoryData.progressAdded = Number(progressAdded);
    if (createdAt) updateHistoryData.createdAt = new Date(createdAt);

    const updatedHistory = await prisma.improvementRecordHistory.update({
      where: { id: historyId },
      data: updateHistoryData,
    });

    // Kaydın tüm geçmişini çekip en son adıma göre ana kaydı güncelle
    const allHistories = await prisma.improvementRecordHistory.findMany({
      where: { recordId },
      orderBy: { createdAt: 'desc' }
    });

    const latest = allHistories[0];
    if (latest && latest.id === historyId) {
      const parentUpdate: any = {
        updatedBy: user.username,
      };
      if (updatedHistory.newNote !== undefined) {
        parentUpdate.currentNote = updatedHistory.newNote;
      }
      if (updatedHistory.newStatus) {
        parentUpdate.status = updatedHistory.newStatus;
      }
      if (updatedHistory.progress !== undefined && updatedHistory.progress !== null) {
        parentUpdate.progress = updatedHistory.progress;
      }
      await prisma.improvementRecord.update({
        where: { id: recordId },
        data: parentUpdate,
      });
    }

    // Güncel kaydı ve formatlanmış tarihçeyi döndür
    const fullRecord = await prisma.improvementRecord.findUnique({
      where: { id: recordId },
      include: {
        facility: { select: { id: true, name: true, shortName: true, city: true } },
        histories: { orderBy: { createdAt: 'desc' } }
      }
    });

    const userMap = fullRecord
      ? await getUserFullNamesMap([fullRecord.createdBy, fullRecord.updatedBy, ...fullRecord.histories.map(h => h.changedBy)])
      : undefined;

    res.json({
      success: true,
      message: 'Aksiyon adımı başarıyla güncellendi.',
      data: fullRecord ? {
        ...fullRecord,
        createdByName: (fullRecord.createdBy && userMap?.get(fullRecord.createdBy)) || fullRecord.createdBy || null,
        updatedByName: (fullRecord.updatedBy && userMap?.get(fullRecord.updatedBy)) || fullRecord.updatedBy || null,
        histories: fullRecord.histories.map(h => formatHistoryItem(h, userMap))
      } : null
    });
  } catch (error: any) {
    console.error('Error updating action history:', error);
    res.status(500).json({ success: false, message: error.message });
  }
});

// 9.2 AKSİYON ADIMINI / GEÇMİŞİ SİL (Delete Action History Step & Revert/Recalculate)
router.delete('/records/:recordId/history/:historyId', async (req: AuthRequest, res: Response) => {
  try {
    const user = getUser(req);
    const { recordId, historyId } = req.params;

    const existingHistory = await prisma.improvementRecordHistory.findUnique({
      where: { id: historyId }
    });

    if (!existingHistory || existingHistory.recordId !== recordId) {
      return res.status(404).json({ success: false, message: 'Silinecek aksiyon adımı bulunamadı.' });
    }

    // 1. İlgili geçmiş adımını sil
    await prisma.improvementRecordHistory.delete({
      where: { id: historyId }
    });

    // 2. Kalan adımları tarihe göre en yeni başta olacak şekilde sıralı al
    const remaining = await prisma.improvementRecordHistory.findMany({
      where: { recordId },
      orderBy: { createdAt: 'desc' }
    });

    // 3. Ana kaydın durum, ilerleme ve son notunu en güncel kalan adıma göre geriye al
    const parentUpdate: any = {
      updatedBy: user.username,
    };

    if (remaining.length > 0) {
      const latestRemaining = remaining[0];
      parentUpdate.currentNote = latestRemaining.newNote || null;
      parentUpdate.status = latestRemaining.newStatus || (
        latestRemaining.progress === 100 ? 'Tamamlandı' : (latestRemaining.progress && latestRemaining.progress > 0 ? 'Devam Ediyor' : 'Başlamadı')
      );
      parentUpdate.progress = latestRemaining.progress !== undefined && latestRemaining.progress !== null
        ? latestRemaining.progress
        : (parentUpdate.status === 'Tamamlandı' ? 100 : 0);
    } else {
      // Başka hiçbir aksiyon adımı kalmadıysa kaydı başlangıç haline döndür
      parentUpdate.currentNote = null;
      parentUpdate.status = 'Başlamadı';
      parentUpdate.progress = 0;
    }

    const updatedRecord = await prisma.improvementRecord.update({
      where: { id: recordId },
      data: parentUpdate,
      include: {
        facility: { select: { id: true, name: true, shortName: true, city: true } },
        histories: { orderBy: { createdAt: 'desc' } }
      }
    });

    const userMap = await getUserFullNamesMap([
      updatedRecord.createdBy,
      updatedRecord.updatedBy,
      ...updatedRecord.histories.map(h => h.changedBy)
    ]);

    res.json({
      success: true,
      message: 'Aksiyon adımı silindi ve süreç başarıyla bir önceki adıma güncellendi.',
      data: {
        ...updatedRecord,
        createdByName: (updatedRecord.createdBy && userMap.get(updatedRecord.createdBy)) || updatedRecord.createdBy || null,
        updatedByName: (updatedRecord.updatedBy && userMap.get(updatedRecord.updatedBy)) || updatedRecord.updatedBy || null,
        histories: updatedRecord.histories.map(h => formatHistoryItem(h, userMap))
      }
    });
  } catch (error: any) {
    console.error('Error deleting action history step:', error);
    res.status(500).json({ success: false, message: error.message });
  }
});

// 9. EXCEL İÇE AKTARMA (Sheet Seçimli Toplu Aktarım - Yalnızca Yöneticiler)
router.post('/import-sheet', async (req: AuthRequest, res: Response) => {
  try {
    if (!isImprovementAdmin(req)) {
      return res.status(403).json({ success: false, message: 'Excel içe aktarma yetkisi yalnızca yöneticilere aittir.' });
    }
    const user = getUser(req);
    const {
      facilityId,
      sheetName,
      rows,
      sourceFileName,
      mode = 'append', // 'append' (ekle) veya 'replace' (sekmedekileri sil ve yeniden yaz)
    } = req.body;

    if (!facilityId) {
      return res.status(400).json({ success: false, message: 'Hedef hastane seçilmelidir.' });
    }
    if (!sheetName || !Array.isArray(rows) || rows.length === 0) {
      return res.status(400).json({ success: false, message: 'Geçerli bir sekme ve en az bir satır veri gereklidir.' });
    }

    const mapping = SHEET_MAP[sheetName.trim()];
    const sheetType = mapping?.sheetType || 'MERKEZI_DENETIMLER';
    const moduleGroup = mapping?.moduleGroup || (sheetType === 'MERKEZI_DENETIMLER' ? 'DENETIMLER' : 'ELEKTRIK');

    // Eğer replace modu seçildiyse ilgili hastanenin bu sekmesindeki eski kayıtları temizle
    if (mode === 'replace') {
      await prisma.improvementRecord.deleteMany({
        where: { facilityId, sheetType }
      });
    }

    // Hastane adından dinamik eşleştirme için tesis listesini al
    const allFacilities = await prisma.facility.findMany({
      select: { id: true, name: true, shortName: true }
    });

    let insertedCount = 0;

    for (let i = 0; i < rows.length; i++) {
      const r = rows[i];
      // Tespit metni olmayan boş satırları geç
      const findingText = r.finding || r.Tespitler || r.tespit;
      if (!findingText || String(findingText).trim() === '') {
        continue;
      }

      const rowNoVal = r.rowNo || r['#'] || (i + 1);
      const parsedRowNo = parseInt(String(rowNoVal), 10) || (i + 1);

      // Satırda Hastane Adı varsa ilgili hastaneyi otomatik tespit et
      const rawHospName = (r['Hastane Adı'] || r['Hastane Adi'] || r['Hastane'] || r.facilityName || '').toString().trim();
      let targetFacilityId = facilityId;
      if (rawHospName) {
        const found = allFacilities.find(f =>
          f.name.toLowerCase() === rawHospName.toLowerCase() ||
          (f.shortName && f.shortName.toLowerCase() === rawHospName.toLowerCase()) ||
          f.name.toLowerCase().includes(rawHospName.toLowerCase()) ||
          rawHospName.toLowerCase().includes(f.name.toLowerCase())
        );
        if (found) {
          targetFacilityId = found.id;
        }
      }

      const parseDateVal = (val: any): Date | null => {
        if (!val && val !== 0) return null;
        if (typeof val === 'number') {
          // Excel serial date (days since 1900-01-01)
          if (val > 20000 && val < 60000) {
            return new Date(Math.round((val - 25569) * 86400 * 1000));
          }
        }
        if (typeof val === 'string') {
          const s = val.trim();
          if (!s) return null;
          // Format: DD.MM.YYYY veya DD/MM/YYYY
          const parts = s.split(/[./-]/);
          if (parts.length === 3 && parts[0].length <= 2 && parts[1].length <= 2 && parts[2].length === 4) {
            const day = parseInt(parts[0], 10);
            const month = parseInt(parts[1], 10) - 1;
            const year = parseInt(parts[2], 10);
            const d = new Date(Date.UTC(year, month, day));
            if (!isNaN(d.getTime())) return d;
          }
          const d = new Date(s);
          if (!isNaN(d.getTime())) return d;
        }
        if (val instanceof Date && !isNaN(val.getTime())) {
          return val;
        }
        return null;
      };

      const rawRecordDate = r.recordDate || r.Tarih || r['Tespit Tarihi'] || r['PK Tarihi'] || r['Rapor Tarihi'] || r['Denetim Tarihi'];
      const recordDate = parseDateVal(rawRecordDate);

      const rawDueDate = r.dueDate || r.Termin || r['Termin Tarihi'] || r['Termin'];
      const dueDate = parseDateVal(rawDueDate);

      // Kategori: v4 Excel'de her sekmede Kategori sütunu mevcuttur
      let assignedCategory = (r.category || r.Kategori || r['Kategori'] || '').toString().trim();
      if (!assignedCategory) {
        if (moduleGroup === 'ELEKTRIK') {
          assignedCategory = 'Elektrik Güvenliği';
        } else if (moduleGroup === 'MEKANIK') {
          assignedCategory = 'Mekanik / Tesisat';
        } else if (moduleGroup === 'YANGIN') {
          assignedCategory = 'Yangın Güvenliği';
        } else {
          assignedCategory = 'İş Güvenliği / Fiziksel Riskler';
        }
      }

      // Ekipman No & Ekipman Adı (v4 Excel standartı)
      const equipmentNo = (
        r.equipmentNo ||
        r['Ekipman No'] ||
        r['Ekipman No.'] ||
        r['Ekipman no'] ||
        r['Ekipman Numarası'] ||
        ''
      ).toString().trim() || null;

      const equipmentName = (
        r.equipmentName ||
        r['Ekipman Adı'] ||
        r['Ekipman Adi'] ||
        r['Ekipman Tanımı'] ||
        r['Ekipman Tanimi'] ||
        ''
      ).toString().trim() || null;

      let combinedEquipment = (r.equipment || r.Ekipman || r['Ekipman'] || '').toString().trim() || null;
      if (!combinedEquipment && (equipmentNo || equipmentName)) {
        combinedEquipment = [equipmentNo, equipmentName].filter(Boolean).join(' - ');
      }

      // İş Planı
      const actionPlan = (
        r.actionPlan ||
        r['İş Planı'] ||
        r['Is Plani'] ||
        r['İş planı'] ||
        ''
      ).toString().trim() || null;

      // Aksiyon / Açıklama
      const currentNote = (
        r.currentNote ||
        r['Aksiyon / Açıklama'] ||
        r['Aksiyon/Açıklama'] ||
        r['Aksiyon / Aciklama'] ||
        r['Aksiyon/Aciklama'] ||
        r['Aksiyon Açıklama'] ||
        r['Aksiyon'] ||
        ''
      ).toString().trim() || null;

      // Yeni Eklenen Sütunlar (Teknik Müdür Açıklaması, Keşif Notları, Tahmini/Gerçekleşen Bütçe)
      const technicalManagerDesc = (
        r.technicalManagerDesc ||
        r['Teknik Müdür Açıklaması'] ||
        r['Teknik Mudur Aciklamasi'] ||
        r['Teknik Müdür Açıklaması '] ||
        ''
      ).toString().trim() || null;

      const discoveryNotes = (
        r.discoveryNotes ||
        r['Yapılan Keşif Notları'] ||
        r['Yapilan Kesif Notlari'] ||
        r['Keşif Notları'] ||
        r['Yapılan Keşif Notları '] ||
        ''
      ).toString().trim() || null;

      const rawEst = r.estimatedBudget ?? r['Tahmini Bütçe '] ?? r['Tahmini Bütçe'] ?? r['Tahmini Butce'] ?? r['Tahmini Butce '] ?? null;
      const estimatedBudget = parseBudget(rawEst);

      const rawAct = r.actualBudget ?? r['Gerçekleşen Bütçe'] ?? r['Gerceklesen Butce'] ?? r['Gerçekleşen Bütçe '] ?? null;
      const actualBudget = parseBudget(rawAct);

      await prisma.improvementRecord.create({
        data: {
          facilityId: targetFacilityId,
          moduleGroup,
          sheetType,
          rowNo: parsedRowNo,
          location: (r.location || r.Mahal || r['Mahal'] || '').toString().trim() || null,
          equipment: combinedEquipment,
          equipmentNo,
          equipmentName,
          finding: String(findingText).trim(),
          riskScore: normalizeRiskScore(r.riskScore || r['Risk Skoru'] || r.risk),
          assignedTo: (r.assignedTo || r.Sorumlusu || r.sorumlu || '').toString().trim() || null,
          status: (r.status || r.Durum || 'Başlamadı').toString().trim(),
          actionPlan,
          currentNote,
          auditName: (r.auditName || r['Denetim Adı'] || r['Denetim Adi'] || '').toString().trim() || null,
          category: assignedCategory,
          recordDate,
          dueDate,
          applicationType: (r.applicationType || r.Uygulama || r['Uygulama'] || '').toString().trim() || null,
          technicalManagerDesc,
          discoveryNotes,
          estimatedBudget,
          actualBudget,
          sourceFileName: sourceFileName || 'Excel İçe Aktarım',
          createdBy: user.username,
        }
      });

      insertedCount++;
    }

    res.json({
      success: true,
      message: `${sheetName} sekmesinden ${insertedCount} kayıt başarıyla aktarıldı.`,
      insertedCount,
      sheetType,
    });
  } catch (error: any) {
    console.error('Error importing improvement sheet:', error);
    res.status(500).json({ success: false, message: error.message });
  }
});

// 10. HASTANE VEYA SEKME BAZLI KAYITLARI TEMİZLE / SİL
router.delete('/facility-records', async (req: AuthRequest, res: Response) => {
  try {
    if (!isImprovementAdmin(req)) {
      return res.status(403).json({ success: false, message: 'Bu işlem sadece yöneticiler için yetkilendirilmiştir.' });
    }
    const { facilityId, sheetType } = req.body;

    if (!facilityId) {
      return res.status(400).json({ success: false, message: 'facilityId zorunludur.' });
    }

    const whereClause: any = { facilityId };
    if (sheetType && sheetType !== 'ALL') {
      whereClause.sheetType = sheetType;
    }

    const deleteResult = await prisma.improvementRecord.deleteMany({
      where: whereClause,
    });

    res.json({
      success: true,
      message: `${deleteResult.count} adet kayıt başarıyla silindi.`,
      deletedCount: deleteResult.count,
    });
  } catch (error: any) {
    console.error('Error deleting facility records:', error);
    res.status(500).json({ success: false, message: error.message });
  }
});

// 11. KATEGORİ LİSTESİ YÖNETİMİ
export const DEFAULT_CATEGORIES = [
  'Yangın Güvenliği',
  'Elektrik Güvenliği',
  'Mekanik / Tesisat',
  'Kimyasal Güvenlik',
  'İş Güvenliği / Fiziksel Riskler',
  'Acil Durum & Tahliye',
  'Diğer'
];

// 11.2 SORUMLU BİRİM / KİŞİ VE DENETİM ADI YÖNETİMİ
const DEFAULT_RESPONSIBLES = [
  'Teknik Müdürlük',
  'İSG Birimi',
  'Biyomedikal',
  'Başhekimlik',
  'Destek Hizmetleri',
  'Bilgi İşlem',
];

const DEFAULT_AUDIT_NAMES = [
  'Hastane İç Denetimleri',
  'Merkezi Denetimler',
  'Sağlık Denetimleri',
  'İtfaiye/Yangın Komisyonu Denetimleri',
  'İSG Yangın ve Teknik Alan Saha Turu',
  'Diğer',
];

function registerStringListSettingRoutes(opts: {
  path: string;
  settingKey: string;
  bodyField: string;
  defaults: string[];
  description: string;
  label: string;
}) {
  router.get(opts.path, async (_req: AuthRequest, res: Response) => {
    try {
      const setting = await prisma.improvementSetting.findUnique({
        where: { key: opts.settingKey }
      });
      const list = setting?.value && Array.isArray(setting.value)
        ? setting.value
        : opts.defaults;
      res.json({ success: true, data: list });
    } catch (error: any) {
      res.status(500).json({ success: false, message: error.message });
    }
  });

  router.post(opts.path, async (req: AuthRequest, res: Response) => {
    try {
      const user = getUser(req);
      const isAdmin = !!(
        user.isAdmin ||
        user.isManagement ||
        user.roles?.includes('admin') ||
        user.roles?.includes('management')
      );
      if (!isAdmin) {
        return res.status(403).json({
          success: false,
          message: `${opts.label} listesini yalnızca yöneticiler güncelleyebilir.`,
        });
      }

      const rawList = req.body?.[opts.bodyField];
      if (!Array.isArray(rawList)) {
        return res.status(400).json({ success: false, message: `${opts.label} listesi dizi olmalıdır.` });
      }

      const cleaned: string[] = [];
      const seen = new Set<string>();
      for (const item of rawList) {
        const name = String(item || '').trim();
        if (!name) continue;
        const key = name.toLocaleLowerCase('tr-TR');
        if (seen.has(key)) continue;
        seen.add(key);
        cleaned.push(name);
      }

      const setting = await prisma.improvementSetting.upsert({
        where: { key: opts.settingKey },
        update: { value: cleaned },
        create: {
          key: opts.settingKey,
          value: cleaned,
          description: opts.description,
        },
      });
      res.json({ success: true, data: setting.value });
    } catch (error: any) {
      res.status(500).json({ success: false, message: error.message });
    }
  });
}

registerStringListSettingRoutes({
  path: '/categories',
  settingKey: 'categories',
  bodyField: 'categories',
  defaults: DEFAULT_CATEGORIES,
  description: 'İyileştirme Takip Kategori Listesi',
  label: 'Kategori',
});

registerStringListSettingRoutes({
  path: '/responsibles',
  settingKey: 'responsibles',
  bodyField: 'responsibles',
  defaults: DEFAULT_RESPONSIBLES,
  description: 'İyileştirme Takip Sorumlu Birim / Kişi Listesi',
  label: 'Sorumlu',
});

registerStringListSettingRoutes({
  path: '/audit-names',
  settingKey: 'audit_names',
  bodyField: 'auditNames',
  defaults: DEFAULT_AUDIT_NAMES,
  description: 'İyileştirme Takip Denetim Adı Listesi',
  label: 'Denetim adı',
});

// 11.5 AKSİYON KALIPLARI VE ŞABLON YÖNETİMİ (Step-by-Step Süreç Kalıpları & İlerleme Yüzdeleri)
export const DEFAULT_ACTION_TEMPLATES = [
  {
    id: 'TALEP_ACILDI',
    title: 'Talep Açıldı',
    description: 'Satınalma / bakım talebi sisteme girildi',
    icon: 'FileText',
    color: 'blue',
    suggestedStatus: 'Devam Ediyor',
    progressWeight: 15,
    fields: [
      { key: 'talepNo', label: 'Talep Numarası', type: 'text', placeholder: 'Örn: 2026-9481', required: true },
      { key: 'tarih', label: 'Talep Tarihi', type: 'date', required: false },
      { key: 'aciklama', label: 'Talep Kapsamı / Not', type: 'text', placeholder: 'Kısa not...', required: false }
    ],
    sentenceTemplate: '{tarih} tarihinde #{talepNo} numaralı satınalma/hizmet talebi açılmıştır.{aciklama}',
    isDefault: true,
    isActive: true,
  },
  {
    id: 'IHALE_SURECINDE',
    title: 'İhale Sürecinde',
    description: 'Satınalma / ihale değerlendirme sürecinde',
    icon: 'Scale',
    color: 'purple',
    suggestedStatus: 'Devam Ediyor',
    progressWeight: 30,
    fields: [
      { key: 'ihaleTarihi', label: 'İhale / Toplantı Tarihi', type: 'date', required: false },
      { key: 'teklifSayisi', label: 'Alınan Teklif Sayısı / Detay', type: 'text', placeholder: 'Örn: 3 firma teklifi toplandı', required: false },
      { key: 'aciklama', label: 'Süreç Açıklaması', type: 'text', placeholder: 'İhale komisyonu değerlendirmesi...', required: false }
    ],
    sentenceTemplate: 'İhale ve satınalma değerlendirme sürecine alınmıştır.{ihaleTarihi}{teklifSayisi}{aciklama}',
    isDefault: true,
    isActive: true,
  },
  {
    id: 'SS_VERILDI',
    title: 'SS / Sipariş Verildi',
    description: 'İhale/alım tamamlandı, satınalma siparişi iletildi',
    icon: 'ShoppingCart',
    color: 'emerald',
    suggestedStatus: 'Devam Ediyor',
    progressWeight: 50,
    fields: [
      { key: 'siparisNo', label: 'Sipariş (SS) Numarası', type: 'text', placeholder: 'Örn: SS-84210', required: true },
      { key: 'firma', label: 'Yüklenici / Tedarikçi Firma', type: 'text', placeholder: 'Örn: ABC İklimlendirme Ltd.', required: true },
      { key: 'siparisTarihi', label: 'Sipariş Tarihi', type: 'date', required: false },
      { key: 'aciklama', label: 'Sipariş Detayı / Kapsamı', type: 'text', placeholder: 'Parça/işçilik siparişi onaylandı...', required: false }
    ],
    sentenceTemplate: '{siparisTarihi} tarihinde {firma} firmasına #{siparisNo} nolu satınalma siparişi (SS) iletilmiştir.{aciklama}',
    isDefault: true,
    isActive: true,
  },
  {
    id: 'MALZEME_TEMINI',
    title: 'Malzeme Temini / Bekleniyor',
    description: 'Yedek parça ve malzeme kargoda veya imalatta',
    icon: 'Package',
    color: 'indigo',
    suggestedStatus: 'Devam Ediyor',
    progressWeight: 65,
    fields: [
      { key: 'malzeme', label: 'Malzeme / Parça Adı', type: 'text', placeholder: 'Örn: Danfoss Genleşme Valfi', required: true },
      { key: 'terminTarihi', label: 'Tahmini Teslim Tarihi', type: 'date', required: false },
      { key: 'aciklama', label: 'Tedarik Detayı', type: 'text', placeholder: 'Yurtdışı sipariş...', required: false }
    ],
    sentenceTemplate: '{malzeme} malzemesi sipariş edilmiş olup, tahmini teslim tarihi: {terminTarihi}.{aciklama}',
    isDefault: true,
    isActive: true,
  },
  {
    id: 'FIRMA_BEKLENIYOR',
    title: 'Firma Sahaya Bekleniyor',
    description: 'Firma ile randevu teyit edildi, sahaya gelmesi bekleniyor',
    icon: 'HardHat',
    color: 'amber',
    suggestedStatus: 'Devam Ediyor',
    progressWeight: 70,
    fields: [
      { key: 'firma', label: 'Firma Adı', type: 'text', placeholder: 'Örn: Güven Yangın Sistemleri', required: true },
      { key: 'beklenenTarih', label: 'Sahaya Geliş Tarihi', type: 'date', required: false },
      { key: 'aciklama', label: 'Hazırlık / Çalışma Planı', type: 'text', placeholder: 'Sıcak çalışma izinleri hazırlandı...', required: false }
    ],
    sentenceTemplate: '{firma} firması ile mutabakat sağlanmış olup, {beklenenTarih} tarihinde sahada müdahaleye başlaması beklenmektedir.{aciklama}',
    isDefault: true,
    isActive: true,
  },
  {
    id: 'SAHA_CALISMASI',
    title: 'Saha Çalışması Devam Ediyor',
    description: 'Ekipler sahada montaj / tamirat / bakım yapıyor',
    icon: 'Wrench',
    color: 'cyan',
    suggestedStatus: 'Devam Ediyor',
    progressWeight: 80,
    fields: [
      { key: 'ekip', label: 'Müdahale Eden Ekip / Firma', type: 'text', placeholder: 'Örn: Hastane Biyomedikal / Dış Servis', required: true },
      { key: 'yapilanIslem', label: 'Yapılan Müdahale', type: 'text', placeholder: 'Örn: Kablo çekimi ve montaj', required: true },
      { key: 'aciklama', label: 'İlerleme Notu', type: 'text', placeholder: '%70 tamamlandı...', required: false }
    ],
    sentenceTemplate: '{ekip} tarafından sahada fiziki çalışma başlatılmış olup işlemler devam etmektedir. Çalışma: {yapilanIslem}.{aciklama}',
    isDefault: true,
    isActive: true,
  },
  {
    id: 'TAMAMLANDI',
    title: 'Giderim & Test Tamamlandı',
    description: 'Bulgu giderildi, testler yapıldı ve onaylandı',
    icon: 'CheckCircle2',
    color: 'emerald',
    suggestedStatus: 'Tamamlandı',
    progressWeight: 100,
    fields: [
      { key: 'tamamlanmaTarihi', label: 'Tamamlanma Tarihi', type: 'date', required: false },
      { key: 'yapilanIslem', label: 'Uygulanan Çözüm', type: 'text', placeholder: 'Örn: Pano yenilendi ve devreye alındı', required: true },
      { key: 'testSonucu', label: 'Test & Ölçüm Sonucu', type: 'text', placeholder: 'Örn: Termal ölçüm normal, etiketleme yapıldı', required: false }
    ],
    sentenceTemplate: '{tamamlanmaTarihi} tarihinde bulgu tamamen giderilmiştir. Yapılan işlem: {yapilanIslem}.{testSonucu}',
    isDefault: true,
    isActive: true,
  },
  {
    id: 'DIGER',
    title: 'Diğer / Serbest Aksiyon',
    description: 'Özel veya standart dışı aksiyon girişi',
    icon: 'MoreHorizontal',
    color: 'slate',
    suggestedStatus: 'Devam Ediyor',
    progressWeight: 0,
    fields: [
      { key: 'konu', label: 'Aksiyon Konusu', type: 'text', placeholder: 'Örn: İtfaiye Uygunluk Raporu', required: false },
      { key: 'aciklama', label: 'Açıklama Detayı', type: 'text', placeholder: 'Aksiyon detaylarını yazınız...', required: true }
    ],
    sentenceTemplate: '{konu}{aciklama}',
    isDefault: true,
    isActive: true,
  }
];

router.get('/action-templates', async (_req: AuthRequest, res: Response) => {
  try {
    const setting = await prisma.improvementSetting.findUnique({
      where: { key: 'action_templates' }
    });
    let templates: any[] = setting?.value && Array.isArray(setting.value) && (setting.value as any[]).length > 0
      ? (setting.value as any[])
      : DEFAULT_ACTION_TEMPLATES;

    // Her şablonun progressWeight değerini garantiye al
    templates = templates.map(t => {
      const def = DEFAULT_ACTION_TEMPLATES.find(d => d.id === t.id);
      return {
        ...t,
        progressWeight: t.progressWeight !== undefined ? Number(t.progressWeight) : (def?.progressWeight ?? 10)
      };
    });

    res.json({ success: true, data: templates });
  } catch (error: any) {
    res.status(500).json({ success: false, message: error.message });
  }
});

router.post('/action-templates', async (req: AuthRequest, res: Response) => {
  try {
    const { templates } = req.body;
    if (!Array.isArray(templates)) {
      return res.status(400).json({ success: false, message: 'Şablon listesi dizi olmalıdır.' });
    }
    const setting = await prisma.improvementSetting.upsert({
      where: { key: 'action_templates' },
      update: { value: templates },
      create: { key: 'action_templates', value: templates, description: 'Aksiyon Kalıpları ve Şablon Listesi' }
    });
    res.json({ success: true, data: setting.value });
  } catch (error: any) {
    res.status(500).json({ success: false, message: error.message });
  }
});

// 12. SIRA NUMARALARINI YENİDEN DÜZENLE (Otomatik Boşluk Giderme)
router.post('/renumber', async (req: AuthRequest, res: Response) => {
  try {
    const { facilityId, sheetType } = req.body;
    const whereClause: any = { isArchived: false };
    if (facilityId && facilityId !== 'ALL') {
      whereClause.facilityId = facilityId;
    }
    if (sheetType && sheetType !== 'ALL') {
      whereClause.sheetType = sheetType;
    }

    const records = await prisma.improvementRecord.findMany({
      where: whereClause,
      orderBy: [
        { facilityId: 'asc' },
        { sheetType: 'asc' },
        { rowNo: 'asc' },
        { createdAt: 'asc' }
      ],
      select: { id: true, facilityId: true, sheetType: true, rowNo: true }
    });

    // Her hastane ve sekme grubu için 1'den başlat
    const groups: Record<string, typeof records> = {};
    for (const r of records) {
      const key = `${r.facilityId}_${r.sheetType}`;
      if (!groups[key]) groups[key] = [];
      groups[key].push(r);
    }

    let updatedCount = 0;
    await prisma.$transaction(async (tx) => {
      for (const key of Object.keys(groups)) {
        const list = groups[key];
        for (let i = 0; i < list.length; i++) {
          const expectedNo = i + 1;
          if (list[i].rowNo !== expectedNo) {
            await tx.improvementRecord.update({
              where: { id: list[i].id },
              data: { rowNo: expectedNo }
            });
            updatedCount++;
          }
        }
      }
    });

    res.json({
      success: true,
      message: `Sıra numaraları başarıyla güncellendi. (${updatedCount} kayıt düzeltildi)`,
      updatedCount
    });
  } catch (error: any) {
    console.error('Error renumbering improvement records:', error);
    res.status(500).json({ success: false, message: error.message });
  }
});

// 13. PERİYODİK KONTROL RAPORLARI (PK Takip Bilgileri)
router.get('/periodic-reports', async (req: AuthRequest, res: Response) => {
  try {
    const { facilityId, sheetType = 'TOPRAKLAMA_PK', moduleGroup } = req.query;

    const whereFacility: any = {
      type: { in: ['Hastane', 'hastane', 'HOSPITAL', 'Hospital'] },
      isActive: true,
    };
    if (facilityId && facilityId !== 'ALL') {
      whereFacility.id = facilityId as string;
    }

    const facilities = await prisma.facility.findMany({
      where: whereFacility,
      select: { id: true, name: true, shortName: true },
      orderBy: { name: 'asc' }
    });

    const facilityIds = facilities.map(f => f.id);

    // Her hastane için PK raporlarını çek
    const reports = await prisma.improvementPeriodicReport.findMany({
      where: {
        facilityId: { in: facilityIds },
        sheetType: sheetType as string,
      },
      orderBy: [
        { inspectionDate: 'desc' },
        { startDate: 'desc' },
        { createdAt: 'desc' }
      ]
    });

    // Açık bulgu sayılarını hesapla (İlgili sekmedeki açık ve kritik bulgular)
    const openRecords = await prisma.improvementRecord.findMany({
      where: {
        facilityId: { in: facilityIds },
        sheetType: sheetType as string,
        isArchived: false,
        status: { notIn: ['Tamamlandı', 'İptal Edildi'] }
      },
      select: {
        facilityId: true,
        riskScore: true
      }
    });

    const openCountsByFacility: Record<string, { totalOpen: number; criticalOpen: number }> = {};
    openRecords.forEach(r => {
      if (!openCountsByFacility[r.facilityId]) {
        openCountsByFacility[r.facilityId] = { totalOpen: 0, criticalOpen: 0 };
      }
      openCountsByFacility[r.facilityId].totalOpen++;
      if (r.riskScore === 'Kritik') {
        openCountsByFacility[r.facilityId].criticalOpen++;
      }
    });

    // Her (hastane + ekipman) kombinasyonunun en güncel raporunu eşle
    const latestByFacAndEquip: Record<string, typeof reports[0]> = {};
    const reportCountByFacility: Record<string, number> = {};
    const extractEqKey = (notes?: string | null) => {
      const m = String(notes || '').trim().match(/^\[Ekipman:\s*([^\]]+)\]/i);
      return m ? m[1].trim().toLocaleLowerCase('tr-TR') : '';
    };

    reports.forEach(rep => {
      reportCountByFacility[rep.facilityId] = (reportCountByFacility[rep.facilityId] || 0) + 1;
      const eqKey = extractEqKey(rep.notes);
      const groupKey = `${rep.facilityId}::${eqKey}`;
      if (!latestByFacAndEquip[groupKey]) {
        latestByFacAndEquip[groupKey] = rep;
      }
    });

    const reportsByFacility: Record<string, Array<typeof reports[0]>> = {};
    Object.values(latestByFacAndEquip).forEach(rep => {
      if (!reportsByFacility[rep.facilityId]) reportsByFacility[rep.facilityId] = [];
      reportsByFacility[rep.facilityId].push(rep);
    });

    const now = new Date();
    const buildSummaryRow = (fac: typeof facilities[0], rep: typeof reports[0] | null) => {
      const counts = openCountsByFacility[fac.id] || { totalOpen: 0, criticalOpen: 0 };
      let isOverdue = false;
      let daysRemaining: number | null = null;
      if (rep && rep.nextInspectionDate) {
        const nextDate = new Date(rep.nextInspectionDate);
        const diffMs = nextDate.getTime() - now.getTime();
        daysRemaining = Math.ceil(diffMs / (1000 * 60 * 60 * 24));
        isOverdue = daysRemaining < 0;
      }

      return {
        facility: fac,
        report: rep,
        reportCount: reportCountByFacility[fac.id] || 0,
        openCount: counts.totalOpen,
        openCriticalCount: counts.criticalOpen,
        isOverdue,
        daysRemaining,
      };
    };

    const result: Array<ReturnType<typeof buildSummaryRow>> = [];
    for (const fac of facilities) {
      const facReports = reportsByFacility[fac.id] || [];
      const counts = openCountsByFacility[fac.id] || { totalOpen: 0, criticalOpen: 0 };
      if (facReports.length > 0) {
        for (const rep of facReports) {
          result.push(buildSummaryRow(fac, rep));
        }
      } else if ((facilityId && facilityId !== 'ALL') || counts.totalOpen > 0) {
        result.push(buildSummaryRow(fac, null));
      }
    }

    res.json({ success: true, data: result });
  } catch (error: any) {
    console.error('Error fetching periodic reports:', error);
    res.status(500).json({ success: false, message: error.message });
  }
});

// 13.1 HASTANENİN TÜM GEÇMİŞ PK RAPORLARI
router.get('/periodic-reports/history', async (req: AuthRequest, res: Response) => {
  try {
    const { facilityId, sheetType = 'TOPRAKLAMA_PK' } = req.query;
    if (!facilityId) {
      return res.status(400).json({ success: false, message: 'facilityId zorunludur.' });
    }

    const reports = await prisma.improvementPeriodicReport.findMany({
      where: {
        facilityId: facilityId as string,
        sheetType: sheetType as string,
      },
      include: {
        facility: { select: { id: true, name: true, shortName: true } },
        _count: { select: { records: true } }
      },
      orderBy: [
        { inspectionDate: 'desc' },
        { startDate: 'desc' },
        { createdAt: 'desc' }
      ]
    });

    res.json({ success: true, data: reports });
  } catch (error: any) {
    console.error('Error fetching periodic report history:', error);
    res.status(500).json({ success: false, message: error.message });
  }
});

// 13.1.5 PK PDF RAPORUNU OTOMATİK OKU (Teknik Denetim FR.187 vb.)
router.post('/periodic-reports/parse-pdf', uploadMemory.single('file'), async (req: AuthRequest, res: Response) => {
  try {
    let buffer: Buffer | null = req.file?.buffer || null;
    const documentUrl = req.body?.documentUrl ? String(req.body.documentUrl) : '';

    if (!buffer && documentUrl) {
      const cleanRel = documentUrl.replace(/^\/+/, '').replace(/\\/g, '/');
      const fullPath = path.join(process.cwd(), cleanRel);
      if (fs.existsSync(fullPath)) {
        buffer = await fs.promises.readFile(fullPath);
      }
    }

    if (!buffer) {
      return res.status(400).json({ success: false, message: 'PDF dosyası bulunamadı.' });
    }
    const sheetTitle = String(req.body?.sheetTitle || 'Sulu Söndürme PK & Bakım');
    const parsed = await parsePeriodicControlPdfBuffer(buffer, sheetTitle);
    res.json({ success: true, data: parsed });
  } catch (error: any) {
    console.error('Error parsing periodic report PDF:', error);
    res.status(500).json({ success: false, message: error.message || 'PDF okunamadı.' });
  }
});

const ALLOWED_BULK_PDF_USERS = new Set([
  'metin.salik',
  'murat.bakal',
  'fatmagamze.nargozonder',
]);

function isAuthorizedForBulkPdf(username?: string | null): boolean {
  const norm = String(username || '').trim().toLowerCase().split('@')[0];
  return ALLOWED_BULK_PDF_USERS.has(norm);
}

// 13.1.6 TOPLU (ÇOKLU RAPORLU / ÇOKLU DOSYALI) PK PDF AYRIŞTIRMA VE ÖNİZLEME
router.post('/periodic-reports/bulk-parse-pdf', uploadBulkPdfMemory.array('files', 10), async (req: AuthRequest, res: Response) => {
  try {
    const user = getUser(req);
    if (!isAuthorizedForBulkPdf(user?.username)) {
      return res.status(403).json({
        success: false,
        message: 'Toplu PK PDF yükleme yetkiniz bulunmamaktadır.',
      });
    }

    const uploadedFiles = (req.files as Express.Multer.File[]) || [];
    if (uploadedFiles.length === 0) {
      return res.status(400).json({ success: false, message: 'En az bir PDF dosyası seçilmelidir.' });
    }

    const tempDir = path.join(process.cwd(), 'uploads', 'improvements', '_bulk_temp');
    if (!fs.existsSync(tempDir)) {
      fs.mkdirSync(tempDir, { recursive: true });
    }

    let globalFacilityText = '';
    let totalPages = 0;
    const allReports: any[] = [];
    const fileSummaries: Array<{ bulkFileId: string; originalName: string; totalPages: number; reportCount: number }> = [];

    for (let fIdx = 0; fIdx < uploadedFiles.length; fIdx++) {
      const file = uploadedFiles[fIdx];
      const bulkFileId = `${Date.now()}-${fIdx}-${Math.round(Math.random() * 1e6)}`;
      const tempPath = path.join(tempDir, `${bulkFileId}.pdf`);
      await fs.promises.writeFile(tempPath, file.buffer);

      const parsed = await parseBulkPeriodicPdfBuffer(file.buffer);
      if (!globalFacilityText && parsed.facilityText) {
        globalFacilityText = parsed.facilityText;
      }
      totalPages += parsed.totalPages || 0;

      const taggedReports = (parsed.reports || []).map((r, rIdx) => ({
        ...r,
        id: `${bulkFileId}-${r.id || rIdx}`,
        bulkFileId,
        sourceFileName: file.originalname,
      }));
      allReports.push(...taggedReports);
      fileSummaries.push({
        bulkFileId,
        originalName: file.originalname,
        totalPages: parsed.totalPages,
        reportCount: taggedReports.length,
      });
    }

    res.json({
      success: true,
      data: {
        facilityText: globalFacilityText,
        totalPages,
        files: fileSummaries,
        reports: allReports,
      },
    });
  } catch (error: any) {
    console.error('Error bulk parsing periodic report PDF:', error);
    res.status(500).json({ success: false, message: error.message || 'Toplu PDF okunamadı.' });
  }
});

// 13.1.7 TOPLU PK PDF ONAYLA, BÖL VE SİSTEME AKTAR
router.post('/periodic-reports/bulk-import', async (req: AuthRequest, res: Response) => {
  const user = getUser(req);
  if (!isAuthorizedForBulkPdf(user?.username)) {
    return res.status(403).json({
      success: false,
      message: 'Toplu PK PDF aktarma yetkiniz bulunmamaktadır.',
    });
  }

  const { facilityId, bulkFileId, items } = req.body as {
    facilityId?: string;
    bulkFileId?: string;
    items?: Array<{
      bulkFileId?: string;
      reportNo?: string;
      reportTitle: string;
      equipmentName?: string;
      moduleGroup: 'ELEKTRIK' | 'MEKANIK' | 'YANGIN';
      sheetType: string;
      firmName?: string;
      inspectorName?: string;
      inspectionDate?: string;
      nextInspectionDate?: string;
      reportDate?: string;
      result: 'Uygun' | 'Uygun Değil';
      pageIndices: number[];
      deficiencies?: Array<{
        finding: string;
        riskScore?: string;
        actionPlan?: string;
        standardNoteCode?: string;
        assignedTo?: string;
      }>;
    }>;
  };

  if (!facilityId) {
    return res.status(400).json({ success: false, message: 'Hastane / Tesis seçimi zorunludur.' });
  }
  if (!Array.isArray(items) || items.length === 0) {
    return res.status(400).json({ success: false, message: 'Aktarılacak rapor bulunamadı.' });
  }

  const tempDir = path.join(process.cwd(), 'uploads', 'improvements', '_bulk_temp');
  const usedTempPaths = new Set<string>();

  try {
    const facility = await prisma.facility.findUnique({
      where: { id: facilityId },
      select: { id: true, name: true, shortName: true },
    });
    if (!facility) {
      return res.status(404).json({ success: false, message: 'Seçilen tesis bulunamadı.' });
    }

    const facilityFolder = sanitizeFolderName(facility.shortName || facility.name || 'general');
    const destDir = path.join(process.cwd(), 'uploads', 'improvements', facilityFolder);
    const pdfDocCache = new Map<string, PDFDocument>();

    const getPdfDoc = async (rawId?: string): Promise<PDFDocument> => {
      const safeId = String(rawId || bulkFileId || '').replace(/[^a-zA-Z0-9_-]/g, '');
      if (!safeId) {
        throw new Error('Geçici PDF kimliği eksik.');
      }
      if (pdfDocCache.has(safeId)) {
        return pdfDocCache.get(safeId)!;
      }
      const tPath = path.join(tempDir, `${safeId}.pdf`);
      if (!fs.existsSync(tPath)) {
        throw new Error('Geçici PDF dosyası bulunamadı veya süresi doldu. Lütfen PDF dosyalarını yeniden yükleyin.');
      }
      usedTempPaths.add(tPath);
      const bytes = await fs.promises.readFile(tPath);
      const doc = await PDFDocument.load(bytes);
      pdfDocCache.set(safeId, doc);
      return doc;
    };

    const ELECTRICAL_SHEET_KEYS = new Set([
      'ELEKTRIK_PK', 'TOPRAKLAMA_PK', 'PARATONER_PK', 'JENERATOR_PK',
      'ELEKTRIK_PANO_KONTROLLERI', 'TRAFO', 'UPS',
    ]);
    const FIRE_SHEET_KEYS = new Set([
      'SULU_SONDURME_PK_BAKIM', 'GAZLI_SONDURME_PK_BAKIM',
      'BASINCLANDIRMA_PK_BAKIM', 'YANGIN_ALGILAMA_PK_BAKIM',
    ]);

    let createdReports = 0;
    let updatedReports = 0;
    let createdFindings = 0;

    for (let idx = 0; idx < items.length; idx++) {
      const item = items[idx];
      const modGroup = item.moduleGroup || (
        ELECTRICAL_SHEET_KEYS.has(item.sheetType)
          ? 'ELEKTRIK'
          : FIRE_SHEET_KEYS.has(item.sheetType)
          ? 'YANGIN'
          : 'MEKANIK'
      );

      const srcPdfDoc = await getPdfDoc(item.bulkFileId);

      // İlgili raporun sayfalarını ayrı PDF olarak böl ve kaydet
      const safeRepSlug = sanitizeFolderName(item.reportNo || item.reportTitle || `rapor_${idx + 1}`);
      const splitFileName = `pk-split-${safeRepSlug}-${Date.now()}-${idx}.pdf`;
      const { size } = await splitPdfPagesToFile(srcPdfDoc, item.pageIndices || [], destDir, splitFileName);
      const docObj = {
        url: `/uploads/improvements/${facilityFolder}/${splitFileName}`,
        name: `${item.reportTitle}${item.reportNo ? ` (${item.reportNo})` : ''}.pdf`,
        type: 'application/pdf',
        size,
        uploadedAt: new Date().toISOString(),
      };

      const sDate = item.inspectionDate ? new Date(item.inspectionDate) : (item.reportDate ? new Date(item.reportDate) : new Date());
      let nextDate = item.nextInspectionDate ? new Date(item.nextInspectionDate) : null;
      if (!nextDate) {
        nextDate = new Date(sDate);
        nextDate.setFullYear(nextDate.getFullYear() + 1);
      }
      const rDate = item.reportDate ? new Date(item.reportDate) : sDate;
      const notesStr = item.equipmentName ? `[Ekipman: ${item.equipmentName}]` : null;

      // Aynı tesis + sekme + rapor no varsa güncelle, yoksa yeni oluştur
      const existingReport = item.reportNo
        ? await prisma.improvementPeriodicReport.findFirst({
            where: {
              facilityId,
              sheetType: item.sheetType,
              reportNo: item.reportNo,
            },
          })
        : null;

      let savedReportId: string;
      if (existingReport) {
        const updated = await prisma.improvementPeriodicReport.update({
          where: { id: existingReport.id },
          data: {
            moduleGroup: modGroup,
            reportDate: rDate,
            startDate: sDate,
            inspectionDate: sDate,
            nextInspectionDate: nextDate,
            firmName: item.firmName || existingReport.firmName || 'Teknik Denetim',
            inspectorName: item.inspectorName || existingReport.inspectorName || null,
            result: item.result || 'Uygun',
            notes: notesStr || existingReport.notes,
            documents: [docObj],
          },
        });
        savedReportId = updated.id;
        updatedReports++;
      } else {
        const created = await prisma.improvementPeriodicReport.create({
          data: {
            facilityId,
            moduleGroup: modGroup,
            sheetType: item.sheetType,
            reportNo: item.reportNo || null,
            reportDate: rDate,
            actionType: 'Periyodik Kontrol',
            startDate: sDate,
            inspectionDate: sDate,
            nextInspectionDate: nextDate,
            firmName: item.firmName || 'Teknik Denetim',
            inspectorName: item.inspectorName || null,
            result: item.result || 'Uygun',
            notes: notesStr,
            documents: [docObj],
            createdBy: user.id,
          },
        });
        savedReportId = created.id;
        createdReports++;
      }

      // Seçili uygunsuzlukları bulgu olarak kaydet (tekrar oluşmasını önle)
      const defs = Array.isArray(item.deficiencies) ? item.deficiencies : [];
      if (defs.length > 0) {
        const existingFindings = await prisma.improvementRecord.findMany({
          where: { periodicReportId: savedReportId },
          select: { finding: true },
        });
        const existingSet = new Set(existingFindings.map((f) => String(f.finding || '').trim().toLowerCase()));

        for (const def of defs) {
          const findingText = String(def.finding || '').trim();
          if (!findingText || existingSet.has(findingText.toLowerCase())) continue;
          await prisma.improvementRecord.create({
            data: {
              facilityId,
              moduleGroup: modGroup,
              sheetType: item.sheetType,
              periodicReportId: savedReportId,
              equipmentName: item.equipmentName || item.reportTitle || null,
              finding: findingText,
              actionPlan: def.actionPlan ? String(def.actionPlan).trim() : null,
              standardNoteCode: def.standardNoteCode ? String(def.standardNoteCode).trim() : null,
              assignedTo: def.assignedTo ? String(def.assignedTo).trim() : 'Teknik Hizmetler Müdürlüğü',
              riskScore: def.riskScore || 'Yüksek',
              status: 'Başlamadı',
              recordDate: sDate,
              documents: [docObj],
              createdBy: user.id,
            },
          });
          existingSet.add(findingText.toLowerCase());
          createdFindings++;
        }
      }
    }

    res.json({
      success: true,
      data: {
        createdReports,
        updatedReports,
        createdFindings,
      },
      message: `${createdReports} yeni PK raporu, ${updatedReports} güncelleme ve ${createdFindings} uygunsuzluk bulgusu sisteme aktarıldı.`,
    });
  } catch (error: any) {
    console.error('Error importing bulk periodic reports:', error);
    res.status(500).json({ success: false, message: error.message || 'Toplu içe aktarma sırasında hata oluştu.' });
  } finally {
    for (const tPath of usedTempPaths) {
      try {
        if (fs.existsSync(tPath)) {
          await fs.promises.unlink(tPath);
        }
      } catch {
        // ignore cleanup errors
      }
    }
  }
});

// 13.2 YENİ PK RAPORU EKLE
router.post('/periodic-reports', async (req: AuthRequest, res: Response) => {
  try {
    const user = getUser(req);
    const {
      facilityId,
      moduleGroup = 'ELEKTRIK',
      sheetType = 'TOPRAKLAMA_PK',
      reportNo,
      reportDate,
      isgKatipId,
      actionType = 'Periyodik Kontrol',
      startDate,
      endDate,
      inspectionDate,
      nextInspectionDate,
      firmName,
      inspectorName,
      result = 'Uygun',
      notes,
      documents = [],
    } = req.body;

    if (!facilityId) {
      return res.status(400).json({ success: false, message: 'Hastane seçimi zorunludur.' });
    }

    const sDate = startDate ? new Date(startDate) : (inspectionDate ? new Date(inspectionDate) : new Date());
    let nextDate: Date | null = nextInspectionDate ? new Date(nextInspectionDate) : null;

    // Kural: Elektrik, Mekanik ve Yangın periyodik kontrolleri 1 yıl sürelidir
    if (!nextDate) {
      nextDate = new Date(sDate);
      nextDate.setFullYear(nextDate.getFullYear() + 1);
    }

    const report = await prisma.improvementPeriodicReport.create({
      data: {
        facilityId,
        moduleGroup: getModuleGroup(sheetType, moduleGroup),
        sheetType,
        reportNo: reportNo?.trim() || null,
        reportDate: reportDate ? new Date(reportDate) : null,
        isgKatipId: isgKatipId?.trim() || null,
        actionType,
        startDate: startDate ? new Date(startDate) : null,
        endDate: endDate ? new Date(endDate) : null,
        inspectionDate: inspectionDate ? new Date(inspectionDate) : sDate,
        nextInspectionDate: nextDate,
        firmName: firmName?.trim() || null,
        inspectorName: inspectorName?.trim() || null,
        result: result === 'Uygun Değil' ? 'Uygun Değil' : 'Uygun',
        notes: notes?.trim() || null,
        documents: Array.isArray(documents) ? documents : [],
        createdBy: user.username,
      },
      include: {
        facility: { select: { id: true, name: true, shortName: true } }
      }
    });

    res.json({ success: true, data: report });
  } catch (error: any) {
    console.error('Error creating periodic report:', error);
    res.status(500).json({ success: false, message: error.message });
  }
});

// 13.3 PK RAPORU GÜNCELLE
router.put('/periodic-reports/:id', async (req: AuthRequest, res: Response) => {
  try {
    const { id } = req.params;
    const {
      reportNo,
      reportDate,
      isgKatipId,
      actionType,
      startDate,
      endDate,
      inspectionDate,
      nextInspectionDate,
      firmName,
      inspectorName,
      result,
      notes,
      documents,
    } = req.body;

    const dataToUpdate: any = {};
    if (reportNo !== undefined) dataToUpdate.reportNo = reportNo?.trim() || null;
    if (reportDate !== undefined) dataToUpdate.reportDate = reportDate ? new Date(reportDate) : null;
    if (isgKatipId !== undefined) dataToUpdate.isgKatipId = isgKatipId?.trim() || null;
    if (actionType !== undefined) dataToUpdate.actionType = actionType;
    if (startDate !== undefined) dataToUpdate.startDate = startDate ? new Date(startDate) : null;
    if (endDate !== undefined) dataToUpdate.endDate = endDate ? new Date(endDate) : null;
    if (inspectionDate !== undefined) dataToUpdate.inspectionDate = inspectionDate ? new Date(inspectionDate) : null;
    if (nextInspectionDate !== undefined) dataToUpdate.nextInspectionDate = nextInspectionDate ? new Date(nextInspectionDate) : null;
    if (firmName !== undefined) dataToUpdate.firmName = firmName?.trim() || null;
    if (inspectorName !== undefined) dataToUpdate.inspectorName = inspectorName?.trim() || null;
    if (result !== undefined) dataToUpdate.result = result;
    if (notes !== undefined) dataToUpdate.notes = notes?.trim() || null;
    if (documents !== undefined && Array.isArray(documents)) dataToUpdate.documents = documents;

    const updated = await prisma.improvementPeriodicReport.update({
      where: { id },
      data: dataToUpdate,
      include: {
        facility: { select: { id: true, name: true, shortName: true } }
      }
    });

    res.json({ success: true, data: updated });
  } catch (error: any) {
    console.error('Error updating periodic report:', error);
    res.status(500).json({ success: false, message: error.message });
  }
});

// 13.4 PK RAPORU SİL
router.delete('/periodic-reports/:id', async (req: AuthRequest, res: Response) => {
  try {
    const { id } = req.params;
    await prisma.improvementPeriodicReport.delete({
      where: { id }
    });
    res.json({ success: true, message: 'Periyodik kontrol raporu silindi.' });
  } catch (error: any) {
    console.error('Error deleting periodic report:', error);
    res.status(500).json({ success: false, message: error.message });
  }
});

// ============================================================================
// 14. DOĞRULAMA YETKİLİLERİ YÖNETİMİ & 4. ADIM DOĞRULAMA KAYITLARI
// ============================================================================

async function syncRecordVerificationSummary(recordId: string) {
  const latest = await prisma.improvementRecordVerification.findFirst({
    where: { recordId },
    orderBy: [{ verificationDate: 'desc' }, { createdAt: 'desc' }]
  });

  if (latest) {
    await prisma.improvementRecord.update({
      where: { id: recordId },
      data: {
        verificationStatus: latest.result,
        verifiedAt: latest.verificationDate,
        verifiedBy: latest.verifiedBy,
      }
    });
  } else {
    await prisma.improvementRecord.update({
      where: { id: recordId },
      data: {
        verificationStatus: 'BEKLIYOR',
        verifiedAt: null,
        verifiedBy: null,
      }
    });
  }
}

// 14.1 DOĞRULAMA YETKİLİLERİNİ GETİR
router.get('/verifiers', async (req: AuthRequest, res: Response) => {
  try {
    const [authorizedUsernames, canVerify] = await Promise.all([
      getAuthorizedVerifierUsernames(),
      canUserVerify(req)
    ]);

    const isAdmin = isImprovementAdmin(req);
    let users: Array<{
      username: string;
      fullName: string;
      department: string | null;
      title: string | null;
      facilities: string[];
      isAdmin: boolean;
    }> = [];

    if (isAdmin) {
      const dbUsers = await prisma.user.findMany({
        where: { isActive: true },
        select: {
          username: true,
          fullName: true,
          department: true,
          title: true,
          roles: {
            select: {
              role: { select: { name: true } }
            }
          },
          facilities: {
            select: {
              facility: { select: { name: true, shortName: true } }
            }
          }
        },
        orderBy: { fullName: 'asc' }
      });

      users = dbUsers.map(u => ({
        username: u.username,
        fullName: u.fullName || u.username,
        department: u.department,
        title: u.title,
        facilities: u.facilities.map(f => f.facility?.shortName || f.facility?.name || '').filter(Boolean),
        isAdmin: u.roles.some(r => r.role.name === 'admin'),
      }));
    }

    res.json({
      success: true,
      data: {
        authorizedUsernames,
        canVerify,
        users,
      }
    });
  } catch (error: any) {
    console.error('Error fetching verifiers:', error);
    res.status(500).json({ success: false, message: error.message });
  }
});

// 14.2 DOĞRULAMA YETKİLİLERİNİ KAYDET (Yalnızca Yöneticiler)
router.post('/verifiers', async (req: AuthRequest, res: Response) => {
  try {
    if (!isImprovementAdmin(req)) {
      return res.status(403).json({
        success: false,
        message: 'Doğrulama yetkilerini yalnızca yöneticiler düzenleyebilir.'
      });
    }

    const raw = req.body?.authorizedUsernames;
    if (!Array.isArray(raw)) {
      return res.status(400).json({
        success: false,
        message: 'authorizedUsernames alanı dizi olmalıdır.'
      });
    }

    const cleaned = Array.from(new Set(raw.map((u: any) => String(u || '').trim()).filter(Boolean)));

    await prisma.improvementSetting.upsert({
      where: { key: VERIFICATION_SETTING_KEY },
      update: { value: cleaned },
      create: {
        key: VERIFICATION_SETTING_KEY,
        value: cleaned,
        description: 'İyileştirme Bulguları 4. Adım Doğrulama Yetkisine Sahip Kullanıcılar',
      }
    });

    res.json({
      success: true,
      data: { authorizedUsernames: cleaned },
      message: `${cleaned.length} kullanıcıya doğrulama yetkisi kaydedildi.`
    });
  } catch (error: any) {
    console.error('Error saving verifiers:', error);
    res.status(500).json({ success: false, message: error.message });
  }
});

// 14.3 YENİ DOĞRULAMA KAYDI EKLE (Mevcut durumu Tamamlandı olsa bile çalışır, sadece yetkili kişiler)
router.post('/records/:id/verifications', async (req: AuthRequest, res: Response) => {
  try {
    const allowed = await canUserVerify(req);
    if (!allowed) {
      return res.status(403).json({
        success: false,
        message: 'Bu işlem için Doğrulama Yetkisi gereklidir. Yöneticinizden yetki talep ediniz.'
      });
    }

    const user = getUser(req);
    const { id } = req.params;
    const {
      result = 'DOGRULANDI',
      verificationDate,
      notes,
      checkedActions = [],
      photos = [],
      documents = [],
      reopenFinding = false,
    } = req.body;

    if (!notes || !String(notes).trim()) {
      return res.status(400).json({
        success: false,
        message: 'Doğrulama değerlendirme açıklaması zorunludur.'
      });
    }

    const validResult = ['DOGRULANDI', 'KISMI', 'RED'].includes(String(result))
      ? String(result)
      : 'DOGRULANDI';

    const existing = await prisma.improvementRecord.findUnique({ where: { id } });
    if (!existing) {
      return res.status(404).json({ success: false, message: 'Bulgu kaydı bulunamadı.' });
    }

    const verDate = verificationDate ? new Date(verificationDate) : new Date();
    const validPhotos = Array.isArray(photos) ? photos.slice(0, 6) : [];
    const validDocs = Array.isArray(documents) ? documents : [];
    const validChecked = Array.isArray(checkedActions) ? checkedActions : [];

    await prisma.improvementRecordVerification.create({
      data: {
        recordId: id,
        result: validResult,
        verificationDate: verDate,
        notes: String(notes).trim(),
        checkedActions: validChecked as any,
        photos: validPhotos as any,
        documents: validDocs as any,
        verifiedBy: user.username,
        verifiedByName: user.fullName || user.username,
      }
    });

    await syncRecordVerificationSummary(id);

    // Opsiyonel: Uygun değil / Kısmi seçildiyse ve kullanıcı bulguyu yeniden açmak istediyse
    let nextStatus = existing.status;
    let nextProgress = existing.progress;
    if (reopenFinding && validResult !== 'DOGRULANDI' && existing.status === 'Tamamlandı') {
      nextStatus = 'Devam Ediyor';
      nextProgress = 75;
      await prisma.improvementRecord.update({
        where: { id },
        data: {
          status: nextStatus,
          progress: nextProgress,
          updatedBy: user.username,
        }
      });
    }

    const resultLabel = VERIFICATION_RESULT_LABELS[validResult] || validResult;
    const checkedCount = validChecked.filter((a: any) => a?.checked).length;
    const summaryPrefix = checkedCount > 0
      ? `[${resultLabel} • ${checkedCount} aksiyon kontrol edildi] `
      : `[${resultLabel}] `;

    await prisma.improvementRecordHistory.create({
      data: {
        recordId: id,
        previousNote: existing.currentNote,
        newNote: `${summaryPrefix}${String(notes).trim()}`,
        previousStatus: existing.status,
        newStatus: nextStatus,
        progress: nextProgress,
        progressAdded: 0,
        stepType: 'DOGRULAMA',
        stepTitle: `Doğrulama Kontrolü: ${resultLabel}`,
        evidencePhotos: {
          photos: validPhotos,
          documents: validDocs,
          stepType: 'DOGRULAMA',
          stepTitle: `Doğrulama Kontrolü: ${resultLabel}`,
          stepFields: {
            sonuc: resultLabel,
            dogrulamaTarihi: verDate.toLocaleDateString('tr-TR'),
          }
        },
        changedBy: user.username,
        changedByName: user.fullName || user.username,
      }
    });

    const formatted = await buildFormattedRecordDetail(id, req);
    res.json({
      success: true,
      message: 'Doğrulama kaydı başarıyla eklendi.',
      data: formatted,
    });
  } catch (error: any) {
    console.error('Error creating verification:', error);
    res.status(500).json({ success: false, message: error.message });
  }
});

// 14.4 DOĞRULAMA KAYDINI GÜNCELLE (Yalnızca Doğrulama Yetkilileri)
router.put('/records/:recordId/verifications/:verificationId', async (req: AuthRequest, res: Response) => {
  try {
    const allowed = await canUserVerify(req);
    if (!allowed) {
      return res.status(403).json({
        success: false,
        message: 'Doğrulama kaydını düzenlemek için Doğrulama Yetkisi gereklidir.'
      });
    }

    const { recordId, verificationId } = req.params;
    const {
      result,
      verificationDate,
      notes,
      checkedActions,
      photos,
      documents,
    } = req.body;

    const existingVer = await prisma.improvementRecordVerification.findUnique({
      where: { id: verificationId }
    });

    if (!existingVer || existingVer.recordId !== recordId) {
      return res.status(404).json({ success: false, message: 'Doğrulama kaydı bulunamadı.' });
    }

    const updateData: any = {};
    if (result && ['DOGRULANDI', 'KISMI', 'RED'].includes(String(result))) {
      updateData.result = String(result);
    }
    if (verificationDate) {
      updateData.verificationDate = new Date(verificationDate);
    }
    if (notes !== undefined) {
      if (!String(notes).trim()) {
        return res.status(400).json({ success: false, message: 'Doğrulama açıklaması boş olamaz.' });
      }
      updateData.notes = String(notes).trim();
    }
    if (Array.isArray(checkedActions)) {
      updateData.checkedActions = checkedActions;
    }
    if (Array.isArray(photos)) {
      updateData.photos = photos.slice(0, 6);
    }
    if (Array.isArray(documents)) {
      updateData.documents = documents;
    }

    await prisma.improvementRecordVerification.update({
      where: { id: verificationId },
      data: updateData,
    });

    await syncRecordVerificationSummary(recordId);

    const formatted = await buildFormattedRecordDetail(recordId, req);
    res.json({
      success: true,
      message: 'Doğrulama kaydı güncellendi.',
      data: formatted,
    });
  } catch (error: any) {
    console.error('Error updating verification:', error);
    res.status(500).json({ success: false, message: error.message });
  }
});

// 14.5 DOĞRULAMA KAYDINI SİL (Yalnızca Doğrulama Yetkilileri)
router.delete('/records/:recordId/verifications/:verificationId', async (req: AuthRequest, res: Response) => {
  try {
    const allowed = await canUserVerify(req);
    if (!allowed) {
      return res.status(403).json({
        success: false,
        message: 'Doğrulama kaydını silmek için Doğrulama Yetkisi gereklidir.'
      });
    }

    const { recordId, verificationId } = req.params;
    const existingVer = await prisma.improvementRecordVerification.findUnique({
      where: { id: verificationId }
    });

    if (!existingVer || existingVer.recordId !== recordId) {
      return res.status(404).json({ success: false, message: 'Doğrulama kaydı bulunamadı.' });
    }

    await prisma.improvementRecordVerification.delete({
      where: { id: verificationId }
    });

    await syncRecordVerificationSummary(recordId);

    const formatted = await buildFormattedRecordDetail(recordId, req);
    res.json({
      success: true,
      message: 'Doğrulama kaydı silindi.',
      data: formatted,
    });
  } catch (error: any) {
    console.error('Error deleting verification:', error);
    res.status(500).json({ success: false, message: error.message });
  }
});

function resolvePublicBaseUrl(req: AuthRequest, bodyOrigin?: string): string {
  const candidates = [
    bodyOrigin,
    typeof req.headers.origin === 'string' ? req.headers.origin : undefined,
  ];

  for (const candidate of candidates) {
    if (candidate && /^https?:\/\/[^/\s]+/i.test(candidate.trim())) {
      return candidate.trim().replace(/\/$/, '');
    }
  }

  const forwardedHost =
    (typeof req.headers['x-forwarded-host'] === 'string' && req.headers['x-forwarded-host'].split(',')[0].trim()) ||
    req.get('host');
  const forwardedProto =
    (typeof req.headers['x-forwarded-proto'] === 'string' && req.headers['x-forwarded-proto'].split(',')[0].trim()) ||
    req.protocol ||
    'http';

  if (forwardedHost) {
    return `${forwardedProto}://${forwardedHost}`.replace(/\/$/, '');
  }

  return (process.env.FRONTEND_URL || 'http://localhost').replace(/\/$/, '');
}

async function buildFindingPhotosEmailSection(findingPhotos: any): Promise<{
  photosSection: string;
  attachments: { filename: string; content: Buffer; contentType: string; cid: string }[];
}> {
  if (!Array.isArray(findingPhotos) || findingPhotos.length === 0) {
    return { photosSection: '', attachments: [] };
  }

  const attachments: { filename: string; content: Buffer; contentType: string; cid: string }[] = [];
  const cells: string[] = [];

  for (let i = 0; i < Math.min(findingPhotos.length, 6); i++) {
    const item = findingPhotos[i];
    const relUrl = typeof item?.url === 'string' ? item.url : '';
    if (!relUrl.startsWith('/uploads/')) continue;

    const absPath = path.resolve(process.cwd(), relUrl.replace(/^\/+/, ''));
    const uploadsRoot = path.resolve(process.cwd(), 'uploads');
    if (!absPath.startsWith(uploadsRoot) || !fs.existsSync(absPath)) continue;

    try {
      const jpgBuffer = await sharp(absPath)
        .rotate()
        .resize({ width: 720, withoutEnlargement: true })
        .jpeg({ quality: 82 })
        .toBuffer();

      const cid = `finding-photo-${i}@isg-portal`;
      const baseName = path.basename(absPath, path.extname(absPath));
      attachments.push({
        filename: `${baseName}.jpg`,
        content: jpgBuffer,
        contentType: 'image/jpeg',
        cid,
      });
      cells.push(
        `<td width="50%" valign="top" style="padding:6px;">
          <div style="border:1px solid #e2e8f0;background-color:#f8fafc;padding:6px;text-align:center;">
            <img src="cid:${cid}" alt="Bulgu Fotoğrafı ${i + 1}" width="260" style="display:block;width:100%;max-width:260px;height:auto;margin:0 auto;border:0;" />
          </div>
        </td>`
      );
    } catch (imgErr) {
      console.warn('Finding photo embed skipped:', absPath, imgErr);
    }
  }

  if (cells.length === 0) {
    return { photosSection: '', attachments: [] };
  }

  const rows: string[] = [];
  for (let i = 0; i < cells.length; i += 2) {
    const second = cells[i + 1] || '<td width="50%" style="padding:6px;">&nbsp;</td>';
    rows.push(`<tr>${cells[i]}${second}</tr>`);
  }

  const photosSection = `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%;border-collapse:collapse;margin:16px 0 8px 0;">
    <tr>
      <td colspan="2" style="padding:0 0 8px 0;font-size:13px;font-weight:700;color:#0f172a;">
        Bulgu Fotoğrafları (${attachments.length})
      </td>
    </tr>
    ${rows.join('')}
  </table>`;

  return { photosSection, attachments };
}

async function resolveImprovementNotificationContext(
  recordId: string,
  req: AuthRequest,
  explicitUsernames?: string[],
  bodyOrigin?: string
) {
  const record = await prisma.improvementRecord.findUnique({
    where: { id: recordId },
    include: { facility: { select: { id: true, name: true } } },
  });

  if (!record) return null;

  const deptName = (record.assignedTo || '').trim();
  let targetUsernames: string[] = Array.isArray(explicitUsernames) ? explicitUsernames : [];

  if (targetUsernames.length === 0 && deptName) {
    const mappingSetting = await prisma.improvementSetting.findUnique({
      where: { key: 'department_email_owners' },
    });
    const mappings = (mappingSetting?.value as Record<string, string[]>) || {};
    if (Array.isArray(mappings[deptName]) && mappings[deptName].length > 0) {
      targetUsernames = mappings[deptName];
    }
  }

  const users = await prisma.user.findMany({
    where: {
      isActive: true,
      email: { not: null },
      ...(targetUsernames.length > 0
        ? { username: { in: targetUsernames } }
        : deptName
        ? { department: { equals: deptName, mode: 'insensitive' } }
        : { username: '__NONE__' }),
    },
    select: { username: true, fullName: true, email: true },
  });

  const validRecipients = users.filter((u) => u.email && u.email.includes('@'));
  const template = await prisma.notificationTemplate.findUnique({
    where: { code: 'IMPROVEMENT_ACTION_ASSIGNED' },
  });

  const baseUrl = resolvePublicBaseUrl(req, bodyOrigin);
  const actionUrl = `${baseUrl}/operations-management/improvements/records/${record.id}`;
  const dueDateStr = record.dueDate
    ? new Date(record.dueDate).toLocaleDateString('tr-TR')
    : 'Belirtilmemiş';

  const { photosSection, attachments } = await buildFindingPhotosEmailSection(record.findingPhotos);

  const defaultSubject = '[{{facilityName}}] İyileştirme Aksiyonu Atandı ({{departmentName}})';
  const defaultBody = `<p>Sayın <strong>{{userName}}</strong>,</p><p><strong>{{departmentName}}</strong> sorumluluğunda yeni bir aksiyon paylaşılmıştır: {{finding}}</p>{{photosSection}}<p><a href="{{actionUrl}}">Aksiyonu Görüntüle ve İşlem Gir</a></p>`;

  return {
    record,
    deptName,
    validRecipients,
    templateSubject: template?.subject || defaultSubject,
    templateBody: template?.body || defaultBody,
    actionUrl,
    dueDateStr,
    photosSection,
    attachments,
  };
}

// 15. İYİLEŞTİRME SORUMLUSUNA ÖZEL LİNK İLE HTML E-POSTA BİLDİRİMİ GÖNDER
router.post('/records/:id/notify-owner', async (req: AuthRequest, res: Response) => {
  try {
    const { id } = req.params;
    const { usernames: explicitUsernames, origin: bodyOrigin } = (req.body || {}) as {
      usernames?: string[];
      origin?: string;
    };

    const ctx = await resolveImprovementNotificationContext(id, req, explicitUsernames, bodyOrigin);
    if (!ctx) {
      return res.status(404).json({ success: false, message: 'İyileştirme kaydı bulunamadı.' });
    }

    const { record, deptName, validRecipients, templateSubject, templateBody, actionUrl, dueDateStr, photosSection } = ctx;

    if (validRecipients.length === 0) {
      return res.status(400).json({
        success: false,
        message: deptName
          ? `"${deptName}" departmanı için e-posta adresi tanımlı sorumlu bulunamadı. Lütfen Ayarlar > E-posta Şablonları > Departman Sorumlusu sekmesinden sorumlu tanımlayın.`
          : 'Bu kayda henüz sorumlu departman atanmamış.',
      });
    }

    const { sendMail, renderEmailTemplate } = require('../../services/mail');

    const sentRecipients: { fullName: string; email: string }[] = [];
    for (const recipient of validRecipients) {
      const vars = {
        userName: recipient.fullName || recipient.username,
        facilityName: record.facility?.name || record.facilityId,
        departmentName: deptName || 'İlgili Birim',
        finding: record.finding || '',
        riskScore: record.riskScore || 'Belirtilmemiş',
        dueDate: dueDateStr,
        photosSection,
        actionUrl,
      };
      const subject = renderEmailTemplate(templateSubject, vars);
      let html = renderEmailTemplate(templateBody, vars);
      if (photosSection && !templateBody.includes('{{photosSection}}')) {
        html += photosSection;
      }

      await sendMail(recipient.email!, subject, html);
      await prisma.notification.create({
        data: {
          title: `İyileştirme Aksiyonu: ${record.facility?.name || ''}`,
          message: `${deptName || 'Departman'} için aksiyon bildirimi gönderildi: ${(record.finding || '').slice(0, 120)}`,
          type: 'INFO',
          module: 'IMPROVEMENTS',
          username: recipient.username,
          link: `/operations-management/improvements/records/${record.id}`,
        },
      });
      sentRecipients.push({ fullName: recipient.fullName, email: recipient.email! });
    }

    res.json({
      success: true,
      message: `${sentRecipients.length} sorumluya e-posta ve bildirim gönderildi.`,
      recipients: sentRecipients,
    });
  } catch (error: any) {
    console.error('POST /records/:id/notify-owner error:', error);
    res.status(500).json({
      success: false,
      message: error?.message || 'E-posta bildirimi gönderilemedi.',
    });
  }
});

// 16. OUTLOOK 365 İÇİN .EML TASLAĞI İNDİR (SMTP GEREKTİRMEZ)
router.post('/records/:id/eml-draft', async (req: AuthRequest, res: Response) => {
  try {
    const { id } = req.params;
    const { usernames: explicitUsernames, origin: bodyOrigin } = (req.body || {}) as {
      usernames?: string[];
      origin?: string;
    };

    const ctx = await resolveImprovementNotificationContext(id, req, explicitUsernames, bodyOrigin);
    if (!ctx) {
      return res.status(404).json({ success: false, message: 'İyileştirme kaydı bulunamadı.' });
    }

    const { record, deptName, validRecipients, templateSubject, templateBody, actionUrl, dueDateStr, photosSection, attachments } = ctx;
    const { buildEmlDraft, renderEmailTemplate } = require('../../services/mail');

    const recipientNames = validRecipients.map((r) => r.fullName || r.username).join(', ');
    const recipientEmails = validRecipients.map((r) => r.email!).filter(Boolean);

    const vars = {
      userName: recipientNames || 'İlgili Yetkili',
      facilityName: record.facility?.name || record.facilityId,
      departmentName: deptName || 'İlgili Birim',
      finding: record.finding || '',
      riskScore: record.riskScore || 'Belirtilmemiş',
      dueDate: dueDateStr,
      photosSection,
      actionUrl,
    };

    const subject = renderEmailTemplate(templateSubject, vars);
    let html = renderEmailTemplate(templateBody, vars);
    if (photosSection && !templateBody.includes('{{photosSection}}')) {
      html += photosSection;
    }

    const emlBuffer = await buildEmlDraft({
      to: recipientEmails.length > 0 ? recipientEmails : undefined,
      subject,
      html,
      attachments,
    });

    const fileSlug = `iyilestirme-${record.rowNo || record.id.slice(0, 8)}`;
    res.setHeader('Content-Type', 'message/rfc822; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${fileSlug}.eml"`);
    res.send(emlBuffer);
  } catch (error: any) {
    console.error('POST /records/:id/eml-draft error:', error);
    res.status(500).json({
      success: false,
      message: error?.message || 'Outlook taslağı (.eml) oluşturulamadı.',
    });
  }
});

export default router;
