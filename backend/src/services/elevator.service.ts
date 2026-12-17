import { PrismaClient } from '@prisma/client';
import ExcelJS from 'exceljs';
import fs from 'fs';
import {
  parseElevatorPdfBuffer,
  resolveElevatorReportFilePath,
  ParsedElevatorDeficiency
} from './elevator-pdf.service';

const prisma = new PrismaClient();

export const elevatorService = {
  getElevators: async (facilityId: string, filters?: { brand?: string; maintenanceCompany?: string; label?: string; type?: string; inspectionStatus?: string }) => {
    const whereClause: any = {
      facility: { isActive: true }
    };
    if (facilityId !== 'all') {
      whereClause.facilityId = facilityId;
    }
    if (filters?.brand) {
      whereClause.brand = { contains: filters.brand, mode: 'insensitive' };
    }
    if (filters?.maintenanceCompany) {
      whereClause.maintenanceCompany = { contains: filters.maintenanceCompany, mode: 'insensitive' };
    }
    if (filters?.label) {
      whereClause.label = { contains: filters.label, mode: 'insensitive' };
    }
    if (filters?.type) {
      whereClause.type = { contains: filters.type, mode: 'insensitive' };
    }
    if (filters?.inspectionStatus) {
      const now = new Date();
      if (filters.inspectionStatus === 'overdue') {
        whereClause.nextInspectionDate = { lt: now };
      } else if (filters.inspectionStatus === '0-30') {
        const next30 = new Date();
        next30.setDate(next30.getDate() + 30);
        whereClause.nextInspectionDate = { gte: now, lte: next30 };
      } else if (filters.inspectionStatus === '31-90') {
        const next30 = new Date();
        next30.setDate(next30.getDate() + 30);
        const next90 = new Date();
        next90.setDate(next90.getDate() + 90);
        whereClause.nextInspectionDate = { gt: next30, lte: next90 };
      } else if (filters.inspectionStatus === 'missing') {
        whereClause.nextInspectionDate = null;
      }
    }

    return prisma.elevator.findMany({
      where: whereClause,
      orderBy: { createdAt: 'desc' },
      include: {
        facility: true,
        deficiencies: {
          select: {
            id: true,
            itemNo: true,
            status: true,
            severity: true,
            description: true,
            categoryId: true,
            categoryName: true,
            code: true,
            category: {
              select: { name: true, color: true }
            }
          },
          orderBy: [{ itemNo: 'asc' }, { createdAt: 'asc' }]
        }
      }
    });
  },

  getElevatorById: async (id: string) => {
    return prisma.elevator.findUnique({
      where: { id },
      include: {
        facility: true,
        inspections: {
          orderBy: { inspectionDate: 'desc' }
        },
        deficiencies: {
          include: { category: true },
          orderBy: [{ itemNo: 'asc' }, { createdAt: 'asc' }]
        }
      }
    });
  },

  syncDeficienciesFromParsed: async (
    elevatorId: string,
    reportUrl: string,
    parsedItems: ParsedElevatorDeficiency[]
  ) => {
    return prisma.$transaction(async (tx) => {
      const existing = await tx.elevatorDeficiency.findMany({
        where: { elevatorId }
      });

      const resolvedByCode = new Map<string, { resolvedAt: Date | null; notes: string | null }>();
      for (const item of existing) {
        if (item.status === 'Giderildi' && item.code) {
          resolvedByCode.set(item.code, {
            resolvedAt: item.resolvedAt,
            notes: item.notes
          });
        }
      }

      // Aynı rapordan gelen eski kayıtları temizle (manuel eklenenleri koru)
      await tx.elevatorDeficiency.deleteMany({
        where: {
          elevatorId,
          sourceReportUrl: { not: null }
        }
      });

      if (parsedItems.length === 0) return [];

      const created = [];
      for (const item of parsedItems) {
        const prevResolved = item.code ? resolvedByCode.get(item.code) : undefined;
        const row = await tx.elevatorDeficiency.create({
          data: {
            elevatorId,
            categoryId: item.categoryId,
            categoryName: item.categoryName,
            itemNo: item.itemNo,
            code: item.code,
            severity: item.severity,
            description: item.description,
            status: prevResolved ? 'Giderildi' : 'Açık',
            resolvedAt: prevResolved?.resolvedAt || null,
            notes: prevResolved?.notes || null,
            sourceReportUrl: reportUrl
          },
          include: { category: true }
        });
        created.push(row);
      }
      return created;
    });
  },

  parseElevatorReportById: async (elevatorId: string, customReportUrl?: string) => {
    const elevator = await prisma.elevator.findUnique({
      where: { id: elevatorId },
      include: { facility: true }
    });
    if (!elevator) throw new Error('Asansör bulunamadı');

    const targetUrl = customReportUrl || elevator.reportUrl;
    if (!targetUrl) throw new Error('Bu asansöre ait PDF raporu bulunamadı');

    const filePath = resolveElevatorReportFilePath(targetUrl);
    if (!filePath) throw new Error(`PDF dosyası sunucuda bulunamadı: ${targetUrl}`);

    const buffer = await fs.promises.readFile(filePath);
    const parsed = await parseElevatorPdfBuffer(buffer, elevator.label);
    const saved = await elevatorService.syncDeficienciesFromParsed(elevatorId, targetUrl, parsed.deficiencies);

    return {
      elevatorId,
      elevatorNo: elevator.elevatorNo,
      reportUrl: targetUrl,
      numPages: parsed.numPages,
      foundCount: parsed.deficiencies.length,
      savedCount: saved.length,
      deficiencies: saved
    };
  },

  scanBlueElevatorPdfs: async (facilityId?: string, dryRun = false) => {
    const whereClause: any = {
      facility: { isActive: true }
    };
    if (facilityId && facilityId !== 'all') {
      whereClause.facilityId = facilityId;
    }

    const rawElevators = await prisma.elevator.findMany({
      where: whereClause,
      include: {
        facility: { select: { id: true, name: true } },
        inspections: {
          where: { reportUrl: { not: null } },
          orderBy: { inspectionDate: 'desc' },
          take: 1
        }
      },
      orderBy: [{ facilityId: 'asc' }, { elevatorNo: 'asc' }]
    });

    const isBlueLabel = (lbl?: string | null) =>
      (lbl || '')
        .replace(/İ/g, 'i')
        .replace(/I/g, 'i')
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .includes('mavi');

    const allBlueElevators = rawElevators.filter(el => isBlueLabel(el.label));

    const elevators = allBlueElevators.filter(
      el => Boolean(el.reportUrl || el.inspections?.[0]?.reportUrl)
    );

    const results: any[] = [];
    let parsedCount = 0;
    let missingFileCount = 0;
    let zeroMatchCount = 0;
    let totalDeficiencies = 0;

    for (const el of elevators) {
      const targetReportUrl = el.reportUrl || el.inspections?.[0]?.reportUrl || null;
      const filePath = resolveElevatorReportFilePath(targetReportUrl);
      if (!filePath) {
        missingFileCount++;
        results.push({
          elevatorId: el.id,
          elevatorNo: el.elevatorNo,
          elevatorName: el.name,
          facilityName: el.facility?.name || '-',
          reportUrl: targetReportUrl,
          status: 'missing_file',
          foundCount: 0,
          categories: []
        });
        continue;
      }

      try {
        const buffer = await fs.promises.readFile(filePath);
        const parsed = await parseElevatorPdfBuffer(buffer, el.label);
        if (!dryRun) {
          await elevatorService.syncDeficienciesFromParsed(el.id, targetReportUrl!, parsed.deficiencies);
        }
        parsedCount++;
        if (parsed.deficiencies.length === 0) {
          zeroMatchCount++;
        }
        totalDeficiencies += parsed.deficiencies.length;

        const catMap: Record<string, number> = {};
        for (const d of parsed.deficiencies) {
          catMap[d.categoryName] = (catMap[d.categoryName] || 0) + 1;
        }

        results.push({
          elevatorId: el.id,
          elevatorNo: el.elevatorNo,
          elevatorName: el.name,
          facilityName: el.facility?.name || '-',
          reportUrl: targetReportUrl,
          status: parsed.deficiencies.length === 0 ? 'empty_or_scanned' : 'ok',
          rawTextLength: parsed.rawTextLength,
          foundCount: parsed.deficiencies.length,
          categories: Object.entries(catMap).map(([name, count]) => ({ name, count }))
        });
      } catch (err: any) {
        results.push({
          elevatorId: el.id,
          elevatorNo: el.elevatorNo,
          elevatorName: el.name,
          facilityName: el.facility?.name || '-',
          reportUrl: targetReportUrl,
          status: 'error',
          error: err.message,
          foundCount: 0,
          categories: []
        });
      }
    }

    return {
      totalBlueElevators: allBlueElevators.length,
      totalBlueWithReport: elevators.length,
      parsedCount,
      missingFileCount,
      zeroMatchCount,
      totalDeficiencies,
      dryRun,
      results
    };
  },

  getDeficiencies: async (elevatorId: string) => {
    return prisma.elevatorDeficiency.findMany({
      where: { elevatorId },
      include: { category: true },
      orderBy: [{ itemNo: 'asc' }, { createdAt: 'asc' }]
    });
  },

  createDeficiency: async (elevatorId: string, data: any) => {
    let categoryName = data.categoryName || 'Genel / Diğer';
    if (data.categoryId) {
      const cat = await prisma.elevatorDeficiencyCategory.findUnique({ where: { id: data.categoryId } });
      if (cat) categoryName = cat.name;
    }
    return prisma.elevatorDeficiency.create({
      data: {
        elevatorId,
        categoryId: data.categoryId || null,
        categoryName,
        itemNo: data.itemNo ? Number(data.itemNo) : null,
        code: data.code || null,
        severity: data.severity || 'Hafif Kusurlu',
        description: data.description,
        status: data.status || 'Açık',
        notes: data.notes || null
      },
      include: { category: true }
    });
  },

  updateDeficiency: async (deficiencyId: string, data: any) => {
    const updateData: any = {};
    if (data.status !== undefined) {
      updateData.status = data.status;
      updateData.resolvedAt = data.status === 'Giderildi' ? new Date() : null;
    }
    if (data.description !== undefined) updateData.description = data.description;
    if (data.code !== undefined) updateData.code = data.code;
    if (data.severity !== undefined) updateData.severity = data.severity;
    if (data.notes !== undefined) updateData.notes = data.notes;
    if (data.categoryId !== undefined) {
      updateData.categoryId = data.categoryId || null;
      if (data.categoryId) {
        const cat = await prisma.elevatorDeficiencyCategory.findUnique({ where: { id: data.categoryId } });
        if (cat) updateData.categoryName = cat.name;
      } else if (data.categoryName) {
        updateData.categoryName = data.categoryName;
      }
    } else if (data.categoryName !== undefined) {
      updateData.categoryName = data.categoryName;
    }

    return prisma.elevatorDeficiency.update({
      where: { id: deficiencyId },
      data: updateData,
      include: { category: true }
    });
  },

  deleteDeficiency: async (deficiencyId: string) => {
    return prisma.elevatorDeficiency.delete({
      where: { id: deficiencyId }
    });
  },

  addInspection: async (elevatorId: string, data: any) => {
    return prisma.$transaction(async (tx) => {
      const { nextInspectionDate, ...inspectionData } = data;
      const inspection = await tx.elevatorInspection.create({
        data: {
          ...inspectionData,
          elevatorId
        }
      });
      
      // Update elevator's next and last inspection dates only if this new inspection is the most recent one
      if (inspectionData.inspectionDate) {
        const insDate = new Date(inspectionData.inspectionDate);
        const currentElevator = await tx.elevator.findUnique({ where: { id: elevatorId } });

        if (!currentElevator?.lastInspectionDate || insDate >= currentElevator.lastInspectionDate) {
          let nextDate;
          
          if (nextInspectionDate) {
            nextDate = new Date(nextInspectionDate);
          } else {
            nextDate = new Date(insDate);
            nextDate.setFullYear(nextDate.getFullYear() + 1);
          }

          await tx.elevator.update({
            where: { id: elevatorId },
            data: {
              lastInspectionDate: insDate,
              nextInspectionDate: nextDate,
              label: inspectionData.label || undefined,
              ...(inspectionData.reportUrl ? { reportUrl: inspectionData.reportUrl } : {})
            }
          });
        }
      }

      return inspection;
    });
  },

  createElevator: async (data: any) => {
    return prisma.$transaction(async (tx) => {
      const elevator = await tx.elevator.create({
        data
      });

      if (data.lastInspectionDate || data.reportUrl) {
        await tx.elevatorInspection.create({
          data: {
            elevatorId: elevator.id,
            inspectionDate: data.lastInspectionDate ? new Date(data.lastInspectionDate) : new Date(),
            label: data.label || 'Belirsiz',
            reportUrl: data.reportUrl || null,
            inspectorName: data.source || data.maintenanceCompany || null,
            notes: 'İlk kayıt / Ana Rapor'
          }
        });
      }

      return elevator;
    });
  },

  updateElevator: async (id: string, data: any) => {
    return prisma.elevator.update({
      where: { id },
      data
    });
  },

  deleteElevator: async (id: string) => {
    return prisma.elevator.delete({
      where: { id }
    });
  },

  generateTemplate: async () => {
    const facilities = await prisma.facility.findMany({
      where: { isActive: true },
      select: { name: true },
      orderBy: { name: 'asc' }
    });
    
    const brands = await prisma.elevatorBrand.findMany({ select: { name: true }, distinct: ['name'], orderBy: { name: 'asc' } });
    const companies = await prisma.elevatorMaintenanceCompany.findMany({ select: { name: true }, distinct: ['name'], orderBy: { name: 'asc' } });
    const types = await prisma.elevatorType.findMany({ select: { name: true }, distinct: ['name'], orderBy: { name: 'asc' } });
    const labels = await prisma.elevatorLabel.findMany({ select: { name: true }, distinct: ['name'], orderBy: { name: 'asc' } });

    const workbook = new ExcelJS.Workbook();
    const sheet = workbook.addWorksheet('Şablon');
    
    const fillHiddenSheet = (name: string, data: { name: string }[]) => {
      if (data.length === 0) return null;
      const hiddenSheet = workbook.addWorksheet(name, { state: 'hidden' });
      data.forEach((item, index) => {
        hiddenSheet.getCell(`A${index + 1}`).value = item.name;
      });
      return hiddenSheet;
    };

    const facilitiesSheet = fillHiddenSheet('Tesisler', facilities);
    const brandsSheet = fillHiddenSheet('Markalar', brands);
    const companiesSheet = fillHiddenSheet('Firmalar', companies);
    const typesSheet = fillHiddenSheet('Turler', types);
    const labelsSheet = fillHiddenSheet('Etiketler', labels);

    const headers = [
      'Tesis Adı',
      'Asansör No',
      'Asansör Adı',
      'Türü',
      'Etiket',
      'Marka',
      'Model',
      'Seri No',
      'Kapasite (Kg)',
      'Kapasite (Kişi)',
      'Durak Sayısı',
      'Kurulum Yılı',
      'Bakım Firması',
      'Son Muayene Tarihi',
      'Sonraki Muayene Tarihi'
    ];

    sheet.addRow(headers);
    sheet.getRow(1).font = { bold: true };

    for (let i = 2; i <= 1000; i++) {
      if (facilities.length > 0) {
        sheet.getCell(`A${i}`).dataValidation = {
          type: 'list', allowBlank: true, formulae: [`'Tesisler'!$A$1:$A$${facilities.length}`]
        };
      }
      if (types.length > 0) {
        sheet.getCell(`D${i}`).dataValidation = {
          type: 'list', allowBlank: true, formulae: [`'Turler'!$A$1:$A$${types.length}`]
        };
      }
      if (labels.length > 0) {
        sheet.getCell(`E${i}`).dataValidation = {
          type: 'list', allowBlank: true, formulae: [`'Etiketler'!$A$1:$A$${labels.length}`]
        };
      }
      if (brands.length > 0) {
        sheet.getCell(`F${i}`).dataValidation = {
          type: 'list', allowBlank: true, formulae: [`'Markalar'!$A$1:$A$${brands.length}`]
        };
      }
      if (companies.length > 0) {
        sheet.getCell(`M${i}`).dataValidation = {
          type: 'list', allowBlank: true, formulae: [`'Firmalar'!$A$1:$A$${companies.length}`]
        };
      }

      // Date validation
      sheet.getCell(`N${i}`).dataValidation = {
        type: 'date', operator: 'greaterThan', showErrorMessage: true, allowBlank: true, formulae: [new Date('1900-01-01')]
      };
      sheet.getCell(`O${i}`).dataValidation = {
        type: 'date', operator: 'greaterThan', showErrorMessage: true, allowBlank: true, formulae: [new Date('1900-01-01')]
      };
      
      sheet.getCell(`N${i}`).numFmt = 'dd.mm.yyyy';
      sheet.getCell(`O${i}`).numFmt = 'dd.mm.yyyy';
    }

    // Set column widths
    sheet.columns = headers.map(() => ({ width: 20 }));

    const buffer = await workbook.xlsx.writeBuffer();
    return buffer as any;
  },

  importExcel: async (facilityIdFallback: string, buffer: Buffer) => {
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(buffer as any);
    const sheet = workbook.getWorksheet('Şablon') || workbook.worksheets[0];
    if (!sheet) throw new Error('Şablon sayfası bulunamadı');

    const facilities = await prisma.facility.findMany({ select: { id: true, name: true } });
    const facilityMap = new Map();
    facilities.forEach(f => {
      facilityMap.set(f.name.trim().toLowerCase(), f.id);
      facilityMap.set(f.id.trim().toLowerCase(), f.id);
    });

    let importedCount = 0;

    const rows: any[] = [];
    sheet.eachRow((row, rowNumber) => {
      if (rowNumber === 1) return; // Skip headers
      rows.push(row.values);
    });

    await prisma.$transaction(async (tx) => {
      for (const rowVals of rows) {
        // exceljs row.values is 1-indexed (index 0 is empty)
        const getVal = (idx: number, fallbackDash = false) => {
          const val = rowVals[idx];
          if (val === null || val === undefined || String(val).trim() === '') {
            return fallbackDash ? '-' : null;
          }
          const str = typeof val === 'object' && 'result' in val ? String(val.result).trim() : String(val).trim();
          return str === '' ? (fallbackDash ? '-' : null) : str;
        };

        const tesisAdi = getVal(1);
        const elevatorNo = getVal(2);
        
        if (!elevatorNo) continue;

        let rowFacilityId = facilityIdFallback;
        if (tesisAdi && facilityMap.has(tesisAdi.toLowerCase())) {
          rowFacilityId = facilityMap.get(tesisAdi.toLowerCase())!;
        }

        if (!rowFacilityId) continue;

        // parse date strings or excel date objects
        const getDateVal = (idx: number) => {
          const val = rowVals[idx];
          if (!val) return null;
          if (val instanceof Date) return val;
          const parsed = new Date(val);
          return isNaN(parsed.getTime()) ? null : parsed;
        };

        const dataPayload = {
          name: getVal(3, true),
          type: getVal(4, true),
          label: getVal(5, true),
          brand: getVal(6, true),
          model: getVal(7, true),
          serialNo: getVal(8, true),
          capacityKg: getVal(9, true),
          capacityPerson: getVal(10, true),
          stopsCount: getVal(11, true),
          installationYear: getVal(12, true),
          maintenanceCompany: getVal(13, true),
          lastInspectionDate: getDateVal(14),
          nextInspectionDate: getDateVal(15),
          status: 'Aktif'
        };

        const existingElevator = await tx.elevator.findFirst({
          where: {
            facilityId: rowFacilityId,
            elevatorNo: elevatorNo
          }
        });

        if (existingElevator) {
          await tx.elevator.update({
            where: { id: existingElevator.id },
            data: dataPayload
          });
        } else {
          await tx.elevator.create({
            data: {
              facilityId: rowFacilityId,
              elevatorNo: elevatorNo,
              ...dataPayload
            }
          });
        }
        importedCount++;
      }
    });

    return { success: true, importedCount };
  }
};
