/**
 * Shop service: guests standing at a shop front are served up to the shop's capacity.
 */
import type { Park } from './park';
import type { GuestSystem } from './guests';
import { def, ShopDef } from '../data/defs';
import { shopFront, ShopEntity, hasUpgrade } from './entities';
import { TILE } from './world';
import { DX, DZ } from '../util/math';
import { rotDir } from './entities';

export class ShopSystem {
  private progress = new Map<number, number>();
  private waited = new Map<number, number>();

  constructor(private park: Park, private guests: GuestSystem) {}

  /** position for the k-th customer of a shop */
  standPos(s: ShopEntity, k: number): { x: number; z: number; heading: number } {
    const [fx, fz] = shopFront(s);
    const d = def(s.defId) as ShopDef;
    const dir = rotDir(1, s.rot);
    const cx = (fx + 0.5) * TILE;
    const cz = (fz + 0.5) * TILE;
    // stand near the counter, spread sideways
    const side = (k % 3) - 1;
    const back = Math.floor(k / 3);
    const sx = -DZ[dir];
    const sz = DX[dir];
    const toward = d.w > 1 ? 1.3 : 1.25;
    return {
      x: cx - DX[dir] * (toward - back * 0.9) + sx * side * 0.9,
      z: cz - DZ[dir] * (toward - back * 0.9) + sz * side * 0.9,
      heading: Math.atan2(-DX[dir], -DZ[dir]),
    };
  }

  update(dt: number) {
    const p = this.park;
    for (const s of p.shops) {
      const d = def(s.defId) as ShopDef;
      const big = hasUpgrade(s, 'kitchen');
      const capacity = d.capacity + (big ? 1 : 0);
      const serviceTime = d.serviceTime * (big ? 0.6 : 1);
      // drop guests that left
      s.serving = s.serving.filter((id) => {
        const g = this.guests.map.get(id);
        const ok = !!g && g.state === 'shopping' && g.shopId === s.id;
        if (!ok) {
          this.progress.delete(id);
          this.waited.delete(id);
        }
        return ok;
      });
      for (let i = 0; i < s.serving.length; i++) {
        const id = s.serving[i];
        const g = this.guests.map.get(id)!;
        const pos = this.standPos(s, i);
        // walk to stand position
        const dx = pos.x - g.x;
        const dz = pos.z - g.z;
        const dist = Math.hypot(dx, dz);
        if (dist > 0.05) {
          const k = Math.min(1, (g.speed * dt) / dist);
          g.x += dx * k;
          g.z += dz * k;
          g.heading = Math.atan2(dx, dz);
          g.moving = dist > 0.2;
        } else {
          g.moving = false;
          g.heading = pos.heading;
        }
        g.y = this.guests.surfaceY(g.x, g.z, g.tile);
        if (i < capacity) {
          const t = (this.progress.get(id) ?? 0) + dt;
          this.progress.set(id, t);
          if (t >= serviceTime) {
            this.guests.purchase(g, s);
            g.state = 'walking';
            g.shopId = 0;
            g.thinkT = 1 + Math.random() * 2;
            this.progress.delete(id);
          }
        } else {
          const w = (this.waited.get(id) ?? 0) + dt;
          this.waited.set(id, w);
          if (w > 40) {
            g.state = 'walking';
            g.shopId = 0;
            this.waited.delete(id);
          }
        }
      }
    }
    // newly arrived shoppers register
    for (const g of this.guests.list) {
      if (g.state !== 'shopping' || !g.shopId) continue;
      const s = p.entities.get(g.shopId) as ShopEntity | undefined;
      if (!s) {
        g.state = 'walking';
        continue;
      }
      if (!s.serving.includes(g.id)) s.serving.push(g.id);
    }
  }
}
