import { Router } from 'express';
import { PrismaClient } from '@prisma/client';
import { authMiddleware, adminMiddleware } from '../middleware/auth';
import { ensureDefaultDeficiencyCategories } from '../services/elevator-pdf.service';

const router = Router();
const prisma = new PrismaClient();

// Only Admins can manage elevator settings
router.use(authMiddleware);

// ----- Elevator Brand -----
router.get('/brands', async (req, res) => {
  const { facilityId } = req.query;
  try {
    const brands = await prisma.elevatorBrand.findMany({
      where: facilityId && facilityId !== 'all' ? {
        OR: [
          { facilityId: String(facilityId) },
          { facilityId: 'all' }
        ]
      } : {},
      orderBy: { name: 'asc' }
    });
    res.json(brands);
  } catch (error) {
    res.status(500).json({ error: 'Failed to fetch brands' });
  }
});

router.post('/brands', adminMiddleware, async (req, res) => {
  try {
    const { facilityId, name } = req.body;
    const targetFacilityId = (!facilityId || facilityId === 'all') ? 'all' : String(facilityId);
    const brand = await prisma.elevatorBrand.create({
      data: { facilityId: targetFacilityId, name }
    });
    res.json(brand);
  } catch (error) {
    res.status(500).json({ error: 'Failed to create brand' });
  }
});

router.put('/brands/:id', adminMiddleware, async (req, res) => {
  try {
    const { id } = req.params;
    const { name, facilityId } = req.body;
    const data: any = {};
    if (name !== undefined) data.name = name;
    if (facilityId !== undefined) data.facilityId = facilityId;
    const brand = await prisma.elevatorBrand.update({
      where: { id },
      data
    });
    res.json(brand);
  } catch (error) {
    res.status(500).json({ error: 'Failed to update brand' });
  }
});

router.put('/brands/:id/toggle', adminMiddleware, async (req, res) => {
  try {
    const { id } = req.params;
    const { isActive } = req.body;
    const brand = await prisma.elevatorBrand.update({
      where: { id },
      data: { isActive }
    });
    res.json(brand);
  } catch (error) {
    res.status(500).json({ error: 'Failed to update brand' });
  }
});

router.delete('/brands/:id', adminMiddleware, async (req, res) => {
  try {
    const { id } = req.params;
    await prisma.elevatorBrand.delete({ where: { id } });
    res.json({ success: true });
  } catch (error) {
    res.status(500).json({ error: 'Failed to delete brand' });
  }
});

// ----- Elevator Maintenance Company -----
router.get('/maintenance-companies', async (req, res) => {
  const { facilityId } = req.query;
  try {
    const companies = await prisma.elevatorMaintenanceCompany.findMany({
      where: facilityId && facilityId !== 'all' ? {
        OR: [
          { facilityId: String(facilityId) },
          { facilityId: 'all' }
        ]
      } : {},
      orderBy: { name: 'asc' }
    });
    res.json(companies);
  } catch (error) {
    res.status(500).json({ error: 'Failed to fetch maintenance companies' });
  }
});

router.post('/maintenance-companies', adminMiddleware, async (req, res) => {
  try {
    const { facilityId, name } = req.body;
    const targetFacilityId = (!facilityId || facilityId === 'all') ? 'all' : String(facilityId);
    const company = await prisma.elevatorMaintenanceCompany.create({
      data: { facilityId: targetFacilityId, name }
    });
    res.json(company);
  } catch (error) {
    res.status(500).json({ error: 'Failed to create company' });
  }
});

router.put('/maintenance-companies/:id', adminMiddleware, async (req, res) => {
  try {
    const { id } = req.params;
    const { name, facilityId } = req.body;
    const data: any = {};
    if (name !== undefined) data.name = name;
    if (facilityId !== undefined) data.facilityId = facilityId;
    const company = await prisma.elevatorMaintenanceCompany.update({
      where: { id },
      data
    });
    res.json(company);
  } catch (error) {
    res.status(500).json({ error: 'Failed to update company' });
  }
});

router.put('/maintenance-companies/:id/toggle', adminMiddleware, async (req, res) => {
  try {
    const { id } = req.params;
    const { isActive } = req.body;
    const company = await prisma.elevatorMaintenanceCompany.update({
      where: { id },
      data: { isActive }
    });
    res.json(company);
  } catch (error) {
    res.status(500).json({ error: 'Failed to update company' });
  }
});

router.delete('/maintenance-companies/:id', adminMiddleware, async (req, res) => {
  try {
    const { id } = req.params;
    await prisma.elevatorMaintenanceCompany.delete({ where: { id } });
    res.json({ success: true });
  } catch (error) {
    res.status(500).json({ error: 'Failed to delete company' });
  }
});

// ----- Elevator Type -----
router.get('/types', async (req, res) => {
  const { facilityId } = req.query;
  try {
    const types = await prisma.elevatorType.findMany({
      where: facilityId && facilityId !== 'all' ? {
        OR: [
          { facilityId: String(facilityId) },
          { facilityId: 'all' }
        ]
      } : {},
      orderBy: { name: 'asc' }
    });
    res.json(types);
  } catch (error) {
    res.status(500).json({ error: 'Failed to fetch types' });
  }
});

router.post('/types', adminMiddleware, async (req, res) => {
  try {
    const { facilityId, name } = req.body;
    const targetFacilityId = (!facilityId || facilityId === 'all') ? 'all' : String(facilityId);
    const type = await prisma.elevatorType.create({
      data: { facilityId: targetFacilityId, name }
    });
    res.json(type);
  } catch (error) {
    res.status(500).json({ error: 'Failed to create type' });
  }
});

router.put('/types/:id', adminMiddleware, async (req, res) => {
  try {
    const { id } = req.params;
    const { name, facilityId } = req.body;
    const data: any = {};
    if (name !== undefined) data.name = name;
    if (facilityId !== undefined) data.facilityId = facilityId;
    const type = await prisma.elevatorType.update({
      where: { id },
      data
    });
    res.json(type);
  } catch (error) {
    res.status(500).json({ error: 'Failed to update type' });
  }
});

router.put('/types/:id/toggle', adminMiddleware, async (req, res) => {
  try {
    const { id } = req.params;
    const { isActive } = req.body;
    const type = await prisma.elevatorType.update({
      where: { id },
      data: { isActive }
    });
    res.json(type);
  } catch (error) {
    res.status(500).json({ error: 'Failed to update type' });
  }
});

router.delete('/types/:id', adminMiddleware, async (req, res) => {
  try {
    const { id } = req.params;
    await prisma.elevatorType.delete({ where: { id } });
    res.json({ success: true });
  } catch (error) {
    res.status(500).json({ error: 'Failed to delete type' });
  }
});

// ----- Elevator Status -----
router.get('/statuses', async (req, res) => {
  const { facilityId } = req.query;
  try {
    const statuses = await prisma.elevatorStatus.findMany({
      where: facilityId && facilityId !== 'all' ? {
        OR: [
          { facilityId: String(facilityId) },
          { facilityId: 'all' }
        ]
      } : {},
      orderBy: { name: 'asc' }
    });
    res.json(statuses);
  } catch (error) {
    res.status(500).json({ error: 'Failed to fetch statuses' });
  }
});

router.post('/statuses', adminMiddleware, async (req, res) => {
  try {
    const { facilityId, name } = req.body;
    const targetFacilityId = (!facilityId || facilityId === 'all') ? 'all' : String(facilityId);
    const status = await prisma.elevatorStatus.create({
      data: { facilityId: targetFacilityId, name }
    });
    res.json(status);
  } catch (error) {
    res.status(500).json({ error: 'Failed to create status' });
  }
});

router.put('/statuses/:id', adminMiddleware, async (req, res) => {
  try {
    const { id } = req.params;
    const { name, facilityId } = req.body;
    const data: any = {};
    if (name !== undefined) data.name = name;
    if (facilityId !== undefined) data.facilityId = facilityId;
    const status = await prisma.elevatorStatus.update({
      where: { id },
      data
    });
    res.json(status);
  } catch (error) {
    res.status(500).json({ error: 'Failed to update status' });
  }
});

router.put('/statuses/:id/toggle', adminMiddleware, async (req, res) => {
  try {
    const { id } = req.params;
    const { isActive } = req.body;
    const status = await prisma.elevatorStatus.update({
      where: { id },
      data: { isActive }
    });
    res.json(status);
  } catch (error) {
    res.status(500).json({ error: 'Failed to update status' });
  }
});

router.delete('/statuses/:id', adminMiddleware, async (req, res) => {
  try {
    const { id } = req.params;
    await prisma.elevatorStatus.delete({ where: { id } });
    res.json({ success: true });
  } catch (error) {
    res.status(500).json({ error: 'Failed to delete status' });
  }
});

// ----- Elevator Label -----
router.get('/labels', async (req, res) => {
  const { facilityId } = req.query;
  try {
    const labels = await prisma.elevatorLabel.findMany({
      where: facilityId && facilityId !== 'all' ? {
        OR: [
          { facilityId: String(facilityId) },
          { facilityId: 'all' }
        ]
      } : {},
      orderBy: { name: 'asc' }
    });
    res.json(labels);
  } catch (error) {
    res.status(500).json({ error: 'Failed to fetch labels' });
  }
});

router.post('/labels', adminMiddleware, async (req, res) => {
  try {
    const { facilityId, name, color } = req.body;
    const targetFacilityId = (!facilityId || facilityId === 'all') ? 'all' : String(facilityId);
    const label = await prisma.elevatorLabel.create({
      data: { facilityId: targetFacilityId, name, color }
    });
    res.json(label);
  } catch (error) {
    res.status(500).json({ error: 'Failed to create label' });
  }
});

router.put('/labels/:id', adminMiddleware, async (req, res) => {
  try {
    const { id } = req.params;
    const { name, color, facilityId } = req.body;
    const data: any = {};
    if (name !== undefined) data.name = name;
    if (color !== undefined) data.color = color;
    if (facilityId !== undefined) data.facilityId = facilityId;
    const label = await prisma.elevatorLabel.update({
      where: { id },
      data
    });
    res.json(label);
  } catch (error) {
    res.status(500).json({ error: 'Failed to update label' });
  }
});

router.put('/labels/:id/toggle', adminMiddleware, async (req, res) => {
  try {
    const { id } = req.params;
    const { isActive } = req.body;
    const label = await prisma.elevatorLabel.update({
      where: { id },
      data: { isActive }
    });
    res.json(label);
  } catch (error) {
    res.status(500).json({ error: 'Failed to update label' });
  }
});

router.delete('/labels/:id', adminMiddleware, async (req, res) => {
  try {
    const { id } = req.params;
    await prisma.elevatorLabel.delete({ where: { id } });
    res.json({ success: true });
  } catch (error) {
    res.status(500).json({ error: 'Failed to delete label' });
  }
});

// ----- Elevator Deficiency Categories (PDF & Manuel Uygunsuzluk Kategorileri) -----
router.get('/deficiency-categories', async (req, res) => {
  const { facilityId } = req.query;
  try {
    await ensureDefaultDeficiencyCategories();
    const categories = await prisma.elevatorDeficiencyCategory.findMany({
      where: facilityId && facilityId !== 'all' ? {
        OR: [
          { facilityId: String(facilityId) },
          { facilityId: 'all' }
        ]
      } : {},
      orderBy: { createdAt: 'asc' }
    });
    res.json(categories);
  } catch (error) {
    res.status(500).json({ error: 'Failed to fetch deficiency categories' });
  }
});

router.post('/deficiency-categories', adminMiddleware, async (req, res) => {
  try {
    const { facilityId, name, codePrefixes, keywords, color } = req.body;
    const targetFacilityId = (!facilityId || facilityId === 'all') ? 'all' : String(facilityId);
    const category = await prisma.elevatorDeficiencyCategory.create({
      data: {
        facilityId: targetFacilityId,
        name: String(name || '').trim(),
        codePrefixes: codePrefixes ? String(codePrefixes).trim() : null,
        keywords: keywords ? String(keywords).trim() : null,
        color: color || '#3b82f6'
      }
    });
    res.json(category);
  } catch (error) {
    res.status(500).json({ error: 'Failed to create deficiency category' });
  }
});

router.put('/deficiency-categories/:id', adminMiddleware, async (req, res) => {
  try {
    const { id } = req.params;
    const { name, codePrefixes, keywords, color, facilityId } = req.body;
    const data: any = {};
    if (name !== undefined) data.name = String(name).trim();
    if (codePrefixes !== undefined) data.codePrefixes = codePrefixes ? String(codePrefixes).trim() : null;
    if (keywords !== undefined) data.keywords = keywords ? String(keywords).trim() : null;
    if (color !== undefined) data.color = color;
    if (facilityId !== undefined) data.facilityId = facilityId;
    const category = await prisma.elevatorDeficiencyCategory.update({
      where: { id },
      data
    });
    res.json(category);
  } catch (error) {
    res.status(500).json({ error: 'Failed to update deficiency category' });
  }
});

router.put('/deficiency-categories/:id/toggle', adminMiddleware, async (req, res) => {
  try {
    const { id } = req.params;
    const { isActive } = req.body;
    const category = await prisma.elevatorDeficiencyCategory.update({
      where: { id },
      data: { isActive }
    });
    res.json(category);
  } catch (error) {
    res.status(500).json({ error: 'Failed to update deficiency category' });
  }
});

router.delete('/deficiency-categories/:id', adminMiddleware, async (req, res) => {
  try {
    const { id } = req.params;
    await prisma.elevatorDeficiencyCategory.delete({ where: { id } });
    res.json({ success: true });
  } catch (error) {
    res.status(500).json({ error: 'Failed to delete deficiency category' });
  }
});

export default router;
