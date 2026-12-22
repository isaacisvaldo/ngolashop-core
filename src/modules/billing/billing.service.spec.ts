import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { BillingService } from './billing.service';

const DAY = 24 * 60 * 60 * 1000;
const NOW = new Date('2026-06-15T12:00:00Z');
const inDays = (n: number) => new Date(NOW.getTime() + n * DAY);

const free = { id: 1, slug: 'gratis', name: 'Grátis', price: 0, position: 1, limitProducts: 15, limitImagesPerProduct: 2, limitUsers: 1 };
const crescer = { id: 2, slug: 'crescer', name: 'Crescer', price: 4900, priceQuarterly: 13230, priceAnnual: 49000, position: 2, limitProducts: 100 };
const pro = { id: 3, slug: 'pro', name: 'Pro', price: 12900, priceQuarterly: null, priceAnnual: null, position: 3, limitProducts: null };

function setup() {
  const repo = () => ({
    find: jest.fn().mockResolvedValue([]),
    findOne: jest.fn().mockResolvedValue(null),
    count: jest.fn().mockResolvedValue(0),
    exists: jest.fn().mockResolvedValue(false),
    update: jest.fn().mockResolvedValue({ affected: 1 }),
    create: jest.fn((x: object) => x),
    save: jest.fn((x: object) => Promise.resolve({ id: 99, ...x })),
  });
  const r = { plan: repo(), store: repo(), product: repo(), user: repo(), subscription: repo(), invoice: repo(), pack: repo() };
  r.plan.findOne.mockResolvedValue(free);
  const settings = { getNumber: jest.fn((_key: string, fallback: number) => Promise.resolve(fallback)) };
  const service = new BillingService(
    r.plan as never, r.store as never, r.product as never, r.user as never, r.subscription as never,
    r.invoice as never, settings as never, { send: jest.fn() } as never, { moveNow: jest.fn() } as never, r.pack as never,
  );
  return { service, r };
}

const sub = (over: object) => ({
  id: 10, storeId: 7, planId: 2, plan: crescer, status: 'active', source: 'payment',
  startDate: inDays(-10), endDate: inDays(20), amount: 4900, durationDays: 30, cycle: 'monthly', ...over,
});

describe('BillingService', () => {
  beforeEach(() => jest.useFakeTimers({ now: NOW }));
  afterEach(() => jest.useRealTimers());

  describe('priceFor', () => {
    it('usa os preços definidos no plano', () => {
      const { service } = setup();
      expect(service.priceFor(crescer as never, 'monthly')).toBe(4900);
      expect(service.priceFor(crescer as never, 'quarterly')).toBe(13230);
      expect(service.priceFor(crescer as never, 'annual')).toBe(49000);
    });

    it('sem preço definido, calcula 10% de desconto no trimestre e 10 meses no ano', () => {
      const { service } = setup();
      expect(service.priceFor(pro as never, 'quarterly')).toBe(34830);
      expect(service.priceFor(pro as never, 'annual')).toBe(129000);
    });
  });

  describe('getEffectivePlan', () => {
    it('devolve o plano Grátis quando a loja nunca subscreveu', async () => {
      const { service } = setup();
      await expect(service.getEffectivePlan(7)).resolves.toMatchObject({ state: 'free', plan: { slug: 'gratis' } });
    });

    it('dá prioridade ao plano pago sobre o teste', async () => {
      const { service, r } = setup();
      r.subscription.find.mockResolvedValue([sub({ id: 1, plan: pro, planId: 3, status: 'trialing', source: 'trial' }), sub({ id: 2 })]);
      await expect(service.getEffectivePlan(7)).resolves.toMatchObject({ state: 'active', subscription: { id: 2 } });
    });

    it('mantém o plano durante os 5 dias de tolerância', async () => {
      const { service, r } = setup();
      r.subscription.find.mockResolvedValue([sub({ status: 'expired', endDate: inDays(-4) })]);
      await expect(service.getEffectivePlan(7)).resolves.toMatchObject({ state: 'grace', graceEndsAt: inDays(1) });
    });

    it('volta ao Grátis quando a tolerância acaba', async () => {
      const { service, r } = setup();
      r.subscription.find.mockResolvedValue([sub({ status: 'expired', endDate: inDays(-6) })]);
      await expect(service.getEffectivePlan(7)).resolves.toMatchObject({ state: 'free' });
    });
  });

  describe('limite de produtos', () => {
    it('bloqueia no limite e sugere o plano seguinte', async () => {
      const { service, r } = setup();
      r.product.count.mockResolvedValue(15);
      r.plan.find.mockResolvedValue([free, crescer, pro]);
      const error = await service.assertCanCreateProduct(7).catch((e: ForbiddenException) => e);
      expect(error).toBeInstanceOf(ForbiddenException);
      expect((error as ForbiddenException).getResponse()).toMatchObject({ code: 'PLAN_LIMIT', upgradePlan: { slug: 'crescer' } });
    });

    it('permite criar abaixo do limite', async () => {
      const { service, r } = setup();
      r.product.count.mockResolvedValue(14);
      await expect(service.assertCanCreateProduct(7)).resolves.toBeUndefined();
    });
  });

  describe('quote', () => {
    it('aplica o desconto Fundador enquanto houver vagas', async () => {
      const { service, r } = setup();
      r.plan.findOne.mockResolvedValue(crescer);
      r.store.findOne.mockResolvedValue({ id: 7, isFounder: false });
      r.store.count.mockResolvedValue(49);
      await expect(service.quote(7, 2, 'monthly')).resolves.toMatchObject({ baseAmount: 4900, discountPercent: 50, amount: 2450 });
    });

    it('cobra o preço completo quando as vagas acabam', async () => {
      const { service, r } = setup();
      r.plan.findOne.mockResolvedValue(crescer);
      r.store.findOne.mockResolvedValue({ id: 7, isFounder: false });
      r.store.count.mockResolvedValue(50);
      await expect(service.quote(7, 2, 'monthly')).resolves.toMatchObject({ discountPercent: 0, amount: 4900 });
    });

    it('recusa faturar o plano Grátis', async () => {
      const { service } = setup();
      await expect(service.quote(7, 1, 'monthly')).rejects.toBeInstanceOf(BadRequestException);
    });
  });

  describe('activação de períodos', () => {
    it('uma renovação começa quando o período actual acaba', async () => {
      const { service, r } = setup();
      r.subscription.find.mockResolvedValue([sub({})]);
      r.plan.findOne.mockResolvedValue(crescer);
      jest.spyOn(service, 'syncStore').mockResolvedValue({} as never);
      await expect(service.grantPlan(7, 2, 30, undefined)).resolves.toMatchObject({ startDate: inDays(20), endDate: inDays(50) });
      expect(r.subscription.update).not.toHaveBeenCalled();
    });

    it('uma subida de plano começa já e converte os dias pagos restantes', async () => {
      const { service, r } = setup();
      r.subscription.find.mockResolvedValue([sub({})]);
      r.plan.findOne.mockResolvedValue(pro);
      jest.spyOn(service, 'syncStore').mockResolvedValue({} as never);
      // 20 dias × (4900/30) ÷ (12900/30) = 7,59 → 7 dias de bónus
      await expect(service.grantPlan(7, 3, 30, undefined)).resolves.toMatchObject({ startDate: NOW, durationDays: 37, endDate: inDays(37) });
      expect(r.subscription.update).toHaveBeenCalledWith(10, expect.objectContaining({ status: 'expired' }));
    });
  });

  describe('faturas', () => {
    it('não aprova duas vezes a mesma fatura', async () => {
      const { service, r } = setup();
      r.invoice.findOne.mockResolvedValue({ id: 5, status: 'paid' });
      await expect(service.approveInvoice(5, 1)).rejects.toThrow('já foi processada');
      expect(r.invoice.save).not.toHaveBeenCalled();
    });

    it('exige motivo para rejeitar', async () => {
      const { service, r } = setup();
      r.invoice.findOne.mockResolvedValue({ id: 5, status: 'awaiting_validation' });
      await expect(service.rejectInvoice(5, 1, '  ')).rejects.toThrow('motivo');
    });
  });
});
