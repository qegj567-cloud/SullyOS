// Only media references cross from a media supplement into an existing shop.
type MediaRecord = { id: string; [key: string]: any };

const roomImages = ['wallpaperLeft', 'wallpaperRight', 'floorStyle', 'roomTextureUrl'];

function imageFields(record: any, keys: string[]) {
    return Object.fromEntries(keys.filter(key => typeof record?.[key] === 'string'
        && /^(?:data:image\/|blobref:|https?:\/\/|\/|url\()/i.test(record[key]))
        .map(key => [key, record[key]]));
}

function projectImages(records: MediaRecord[] | undefined, key: string) {
    return (Array.isArray(records) ? records : []).flatMap(record => {
        const fields = imageFields(record, [key]);
        return record?.id && fields[key] ? [{ id: record.id, ...fields }] : [];
    });
}

export function bankMediaRow(row: MediaRecord): MediaRecord {
    if (row.id === 'dollhouse_state') {
        const rooms = Array.isArray(row.data?.rooms) ? row.data.rooms : [];
        return { id: row.id, data: { rooms: rooms.filter((r: MediaRecord) => r?.id).map((room: MediaRecord) => ({
            id: room.id, ...imageFields(room, roomImages), stickers: projectImages(room.stickers, 'url'),
        })) } };
    }
    return { id: row.id, shop: {
        ...imageFields(row.shop, ['background']),
        staff: projectImages(row.shop?.staff, 'avatar'),
        guestbook: projectImages(row.shop?.guestbook, 'avatar'),
    }, firedStaff: projectImages(row.firedStaff, 'avatar') };
}

function patchImages(records: MediaRecord[] | undefined, media: MediaRecord[]) {
    if (!Array.isArray(records)) return records;
    const byId = new Map(media.map(record => [record.id, record]));
    return records.map(record => ({ ...record, ...byId.get(record.id) }));
}

export function restoreBankMedia(store: IDBObjectStore, incoming: MediaRecord) {
    if (incoming.id !== 'main_state' && incoming.id !== 'dollhouse_state') return;
    const media = bankMediaRow(incoming);
    const read = store.get(media.id);
    read.onsuccess = () => {
        const current = read.result;
        if (!current) return;
        if (media.id === 'dollhouse_state') {
            if (!Array.isArray(current.data?.rooms)) return;
            const roomsById = new Map<string, MediaRecord>(media.data.rooms.map((room: MediaRecord) => [room.id, room]));
            const rooms = current.data.rooms.map((room: MediaRecord) => {
                const patch = roomsById.get(room.id);
                return patch ? { ...room, ...patch, stickers: patchImages(room.stickers, patch.stickers) } : room;
            });
            store.put({ ...current, data: { ...current.data, rooms } });
            return;
        }
        if (!current.shop) return;
        const avatars = [...media.firedStaff, ...media.shop.staff];
        const shop = { ...current.shop, ...imageFields(media.shop, ['background']) };
        if (shop.staff) shop.staff = patchImages(shop.staff, avatars);
        if (shop.guestbook) shop.guestbook = patchImages(shop.guestbook, media.shop.guestbook);
        store.put({ ...current, shop, ...(current.firedStaff ? { firedStaff: patchImages(current.firedStaff, avatars) } : {}) });
    };
}
