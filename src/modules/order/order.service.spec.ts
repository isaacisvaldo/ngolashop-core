import { OrderService } from './order.service';
import { Order } from './entities/order.entity';
import { Product } from '../product/entities/product.entity';

const store = { id: 7, isActive: true, deliveryZones: [{ id: 'z1', nome: 'Talatona', custo: 1500, prazoDias: 2 }], payments: null };
const product = { id: 1, name: 'Café', price: 2000, isActive: true, isPublished: true, stockQuantity: 5 };
const dto = {
  storeId: 7, customerName: ' Ana ', customerPhone: '923000000', shippingAddress: 'Rua 1', deliveryZoneId: 'z1',
  items: [{ productId: 1, quantity: 2 }],
};

function setup({ affected = 1, storeRow = store as object | null, products = [product] as object[] } = {}) {
  const saved: Record<string, unknown>[] = [];
  const update = {
    update: jest.fn().mockReturnThis(), set: jest.fn().mockReturnThis(), where: jest.fn().mockReturnThis(),
    execute: jest.fn().mockResolvedValue({ affected }),
  };
  const manager = {
    getRepository: (entity: unknown) => ({
      find: () => Promise.resolve(entity === Product ? products : []),
      create: (x: object) => x,
      save: (x: Record<string, unknown>) => {
        if (entity === Order) saved.push(x);
        return Promise.resolve({ id: 42, ...x });
      },
    }),
    createQueryBuilder: () => update,
  };
  const orders = {
    manager: { transaction: (fn: (m: unknown) => unknown) => fn(manager) },
    findOne: () => Promise.resolve({ id: 42 }),
  };
  const coupons = {
    evaluate: jest.fn().mockResolvedValue({ coupon: { id: 9, code: 'NATAL' }, discount: 400 }),
    consume: jest.fn().mockResolvedValue(undefined),
  };
  const service = new OrderService(
    orders as never, {} as never, {} as never, {} as never,
    { findOne: () => Promise.resolve(storeRow) } as never, coupons as never,
  );
  return { service, saved, coupons, update };
}

describe('OrderService.create', () => {
  it('soma produtos e entrega no total', async () => {
    const { service, saved } = setup();
    await service.create(dto as never);
    expect(saved[0]).toMatchObject({ subtotal: 4000, shippingCost: 1500, total: 5500, status: 'pending', customerName: 'Ana' });
  });

  it('aplica o cupão e consome-o na mesma transacção', async () => {
    const { service, saved, coupons } = setup();
    await service.create({ ...dto, couponCode: 'NATAL' } as never);
    expect(saved[0]).toMatchObject({ discountAmount: 400, couponCode: 'NATAL', total: 5100 });
    expect(coupons.consume).toHaveBeenCalledWith(expect.anything(), 9);
  });

  it('recusa quando outro pedido esgotou o stock', async () => {
    const { service, saved } = setup({ affected: 0 });
    await expect(service.create(dto as never)).rejects.toThrow('Stock insuficiente');
    expect(saved).toHaveLength(0);
  });

  it('não cobra entrega no levantamento em loja', async () => {
    const { service, saved } = setup();
    await service.create({ ...dto, deliveryType: 'pickup' } as never);
    expect(saved[0]).toMatchObject({ shippingCost: 0, total: 4000 });
  });

  it.each([
    ['loja inactiva', { storeRow: { ...store, isActive: false } }, dto, 'não está disponível'],
    ['zona inválida', {}, { ...dto, deliveryZoneId: 'x' }, 'zona de entrega'],
    ['sem morada', {}, { ...dto, shippingAddress: ' ' }, 'morada'],
    ['produto repetido', {}, { ...dto, items: [...dto.items, ...dto.items] }, 'repetido'],
    ['produto de outra loja', { products: [] }, dto, 'não existem nesta loja'],
    ['produto não publicado', { products: [{ ...product, isPublished: false }] }, dto, 'não está disponível'],
  ])('recusa: %s', async (_name, options, input, message) => {
    await expect(setup(options as never).service.create(input as never)).rejects.toThrow(message);
  });
});
