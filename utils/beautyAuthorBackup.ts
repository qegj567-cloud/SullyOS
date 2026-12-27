import {BEAUTY_SHARE_URL} from './beautyShareConfig';
// Private personal-backup data. Never attach this to a public beauty package.
export const BEAUTY_AUTHOR_KEY='sully-beauty-author-identity-v1';
const KEY=BEAUTY_AUTHOR_KEY,SESSION='sully-beauty-author-session-v1',DEFAULTS='sully-beauty-author-defaults-v1';
/**
 * 属于同一位作者的一组设置：作者码与密码、登录会话、投稿时默认填的署名和联系方式。恢复时整组用本机的或整组用备份的。
 * 投稿与本机原件的绑定（beauty_binding_*）不在内：它按作者码存在作品旁边，指向的就是那批作品，跟着作品恢复。
 */
export const BEAUTY_AUTHOR_KEYS:readonly string[]=[KEY,SESSION,DEFAULTS];
export interface BeautyAuthorBackup {version:1;service:string;authorCode:string;password:string}
function checked(value:unknown):BeautyAuthorBackup {
 const v=value as Partial<BeautyAuthorBackup>|null;
 if(v?.version!==1||v.service!==BEAUTY_SHARE_URL||typeof v.authorCode!=='string'||!/^A-[A-F0-9]{16}$/.test(v.authorCode)||typeof v.password!=='string'||v.password.length<12||v.password.length>128)throw Error('作者身份备份无效或不属于当前美化服务');
 return {version:1,service:BEAUTY_SHARE_URL,authorCode:v.authorCode,password:v.password};
}
export function readRememberedBeautyAuthor():BeautyAuthorBackup|null {try{const raw=localStorage.getItem(KEY);return raw?checked(JSON.parse(raw)):null;}catch{return null;}}
export function rememberBeautyAuthor(authorCode:string,password:string){localStorage.setItem(KEY,JSON.stringify(checked({version:1,service:BEAUTY_SHARE_URL,authorCode,password})));}
export function forgetBeautyAuthor(){localStorage.removeItem(KEY);}
// 恢复备份：作者码和密码丢了无法找回，所以不按快照处理。设计见 docs/backup-pipeline.md「美化作者身份」。
const identityOf=(value:unknown):{authorCode:string;password:string;service?:string}|null=>{
 let v=value as any;
 if(typeof v==='string')try{v=JSON.parse(v);}catch{return null;} // 读不出来的内容当作没有身份
 return typeof v?.authorCode==='string'&&typeof v.password==='string'?v:null;
};
export function sameBeautyAuthor(a:unknown,b:unknown):boolean {
 const x=identityOf(a),y=identityOf(b);
 return !!x&&!!y&&x.authorCode===y.authorCode&&x.password===y.password&&x.service===y.service;
}
/** 两边的作者码，给用户辨认。不带密码。 */
export interface BeautyAuthorConflict {local:string;backup:string}
/** 本机和备份各有一个作者身份、又不相同时要先问；其余情况为 null。 */
export function beautyAuthorConflict(theirs:unknown,mine:unknown):BeautyAuthorConflict|null {
 const local=identityOf(mine),backup=identityOf(theirs);
 return local&&backup&&!sameBeautyAuthor(theirs,mine)?{local:local.authorCode,backup:backup.authorCode}:null;
}
/** 这次恢复要不要整组留本机的作者身份：本机有，备份里没有，或两边不同而用户没有选用备份的。 */
export const keepsLocalBeautyAuthor=(theirs:unknown,mine:unknown,replace:boolean):boolean=>
 identityOf(mine)!==null&&!sameBeautyAuthor(theirs,mine)&&!(replace&&identityOf(theirs)!==null);
/** 恢复后换成了备份里的那一位：本机原来那组键要先全部清掉再写备份的，备份没带的不能留着原来那位的。 */
export const replacesLocalBeautyAuthor=(theirs:unknown,mine:unknown,replace:boolean):boolean=>
 identityOf(theirs)!==null&&!sameBeautyAuthor(theirs,mine)&&!keepsLocalBeautyAuthor(theirs,mine,replace);
/** 旧的单用户备份，要不要用备份的在调用前已经定好。要在写投稿默认信息（美化偏好）之前调用。 */
export function importBeautyAuthorBackup(value:unknown){
 if(value===undefined)return;const identity=checked(value);
 if(replacesLocalBeautyAuthor(identity,localStorage.getItem(KEY),true))for(const key of BEAUTY_AUTHOR_KEYS)localStorage.removeItem(key);
 localStorage.setItem(KEY,JSON.stringify(identity));
}
/** 旧的单用户备份：不用包里的作者身份，投稿时默认填的署名和联系方式也不要。 */
export function dropBeautyAuthorBackup(data:{beautyAuthorLocal?:unknown;beautyPreferences?:unknown}){
 delete data.beautyAuthorLocal;
 const values=(data.beautyPreferences as {values?:Record<string,unknown>}|undefined)?.values;
 if(values)delete values[DEFAULTS];
}
