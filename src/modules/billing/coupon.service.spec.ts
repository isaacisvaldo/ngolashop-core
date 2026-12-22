import { BadRequestException } from '@nestjs/common';
import { CouponService } from './coupon.service';

const base = { id: 1, code: 'NATAL', type: 'percent', value: 10, isActive: true, startsAt: null, endsAt: null, maxUses: null, usedCount: 0, minOrderAmount: null };

function setup(coupon: object | null, allowsCoupons = true) {
  const qb = { where: jest.fn().mockReturnThis(), getOne: jest.fn().mockResolvedValue(coupon) };
  const billing = { features: jest.fn().mockResolvedValue({ allowsCoupons }) };
  return new CouponService({ createQueryBuilder: () => qb } as never, billing as never);
}

describe('CouponService.evaluate', () => {
  it('calcula o desconto percentual', async () => {
    await expect(setup(base).evaluate(7, 'natal', 12000)).resolves.toMatchObject({ discount: 1200 });
  });

  it('um desconto fixo nunca ultrapassa o subtotal', async () => {
    await expect(setup({ ...base, type: 'fixed', value: 5000 }).evaluate(7, 'NATAL', 3000)).resolves.toMatchObject({ discount: 3000 });
  });

  it.each([
    ['inexistente', null, 'inválido'],
    ['inactivo', { ...base, isActive: false }, 'inválido'],
    ['ainda não iniciado', { ...base, startsAt: new Date(Date.now() + 60_000) }, 'ainda não está ativo'],
    ['expirado', { ...base, endsAt: new Date(Date.now() - 60_000) }, 'expirou'],
    ['esgotado', { ...base, maxUses: 3, usedCount: 3 }, 'limite de utilizações'],
    ['abaixo do mínimo', { ...base, minOrderAmount: 20000 }, 'exige compras'],
  ])('recusa um cupão %s', async (_name, coupon, message) => {
    await expect(setup(coupon).evaluate(7, 'NATAL', 12000)).rejects.toThrow(message);
  });

  it('recusa quando o plano da loja não inclui cupões', async () => {
    await expect(setup(base, false).evaluate(7, 'NATAL', 12000)).rejects.toBeInstanceOf(BadRequestException);
  });
});
