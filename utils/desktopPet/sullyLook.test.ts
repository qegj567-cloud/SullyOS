import {describe,expect,it} from 'vitest';
import type {CharacterProfile} from '../../types';
import {BUILTIN_SULLY_ID} from '../sullyIdentity';
import {withPetLook} from './usePetLooks';

describe('随行桌宠 · Sully 的默认造型',()=>{
    const look={project:{figure:{body:'01'}},img:'builtin',updatedAt:0};
    const c={id:BUILTIN_SULLY_ID,name:'改过昵称',sprites:{chibi:'room'},chibiStudio:{like520:{img:'old'}}} as unknown as CharacterProfile;
    it('仅为内置角色提供默认值，保留其他手办与原记录',()=>{
        const dressed=withPetLook(c,look);
        expect(dressed.chibiStudio?.vectorPet).toBe(look);
        expect(dressed.chibiStudio?.like520).toBe(c.chibiStudio?.like520);
        expect(c.chibiStudio?.vectorPet).toBeUndefined();
        expect(dressed.sprites?.chibi).toBe('room');
        const other={...c,id:'other',name:'Sully'};
        expect(withPetLook(other,look)).toBe(other);
    });
    it('保留用户已保存的穿搭、发型与眼睛',()=>{
        const saved={...c,chibiStudio:{vectorPet:{project:{hairColor:'#932211'},updatedAt:123}}};
        expect(withPetLook(saved,look)).toBe(saved);
    });
});
