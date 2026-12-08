import "server-only";
import { crc32 } from "node:zlib";

/**
 * A ZIP file written as it goes (an album to download whole): each file stored as it is (photos are
 * compressed already), with UTF-8 names. Plain ZIP, so up to 4 GB and 65 535 files.
 */
export function zipStream(files: AsyncIterable<{ name: string; data: Buffer; at: number }>): ReadableStream<Uint8Array> {
  const central: Buffer[] = [];
  let offset = 0;
  let count = 0;
  const it = files[Symbol.asyncIterator]();
  return new ReadableStream<Uint8Array>({
    async pull(ctl) {
      const next = await it.next();
      if (next.done) {
        const cd = Buffer.concat(central);
        const end = Buffer.alloc(22);
        end.writeUInt32LE(0x06054b50, 0);
        end.writeUInt16LE(count, 8);
        end.writeUInt16LE(count, 10);
        end.writeUInt32LE(cd.length, 12);
        end.writeUInt32LE(offset, 16);
        ctl.enqueue(new Uint8Array(Buffer.concat([cd, end])));
        ctl.close();
        return;
      }
      const { name, data, at } = next.value;
      const nm = Buffer.from(name, "utf8");
      const crc = crc32(data);
      const d = new Date(at);
      const time = (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1);
      const date = ((Math.max(1980, d.getFullYear()) - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate();
      const local = Buffer.alloc(30);
      local.writeUInt32LE(0x04034b50, 0);
      local.writeUInt16LE(20, 4);
      local.writeUInt16LE(0x0800, 6);
      local.writeUInt16LE(0, 8);
      local.writeUInt16LE(time, 10);
      local.writeUInt16LE(date, 12);
      local.writeUInt32LE(crc, 14);
      local.writeUInt32LE(data.length, 18);
      local.writeUInt32LE(data.length, 22);
      local.writeUInt16LE(nm.length, 26);
      const cen = Buffer.alloc(46);
      cen.writeUInt32LE(0x02014b50, 0);
      cen.writeUInt16LE(20, 4);
      cen.writeUInt16LE(20, 6);
      cen.writeUInt16LE(0x0800, 8);
      cen.writeUInt16LE(0, 10);
      cen.writeUInt16LE(time, 12);
      cen.writeUInt16LE(date, 14);
      cen.writeUInt32LE(crc, 16);
      cen.writeUInt32LE(data.length, 20);
      cen.writeUInt32LE(data.length, 24);
      cen.writeUInt16LE(nm.length, 28);
      cen.writeUInt32LE(offset, 42);
      central.push(cen, nm);
      offset += local.length + nm.length + data.length;
      count++;
      ctl.enqueue(new Uint8Array(Buffer.concat([local, nm, data])));
    },
    async cancel() {
      await it.return?.();
    },
  });
}
