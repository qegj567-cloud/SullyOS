// @vitest-environment jsdom
// iOS 安装包不带微博接入（docs/ios-package.md）。从网页版导入的绑定与帖子在 iOS 包里必须不生效、但原样保留。
import {beforeEach,afterEach,expect,it,vi} from 'vitest';

// 同一份测试里先按网页版造出已绑定的数据，再切成 iOS 包取值检查判定处。
const flags=vi.hoisted(()=>({weibo:true}));
vi.mock('./iosPackage',()=>({
    get IS_IOS_PACKAGE(){return !flags.weibo;}, get IS_PACKAGED_APP() {return !flags.weibo;},
    packageHas:(feature:string)=>feature==='weibo'?flags.weibo:true,
}));

import {DB} from './db';
import {saveFriendCircle,readFriendFeed,friendPostsForCharacter,commentOnFriendPost} from './friendFeed';
import {syncedPostEnabled} from './friendFeedActivity';
import {saveWeiboBinding,syncWeibo,readWeiboConnection,fetchWeibo,startWeiboLogin} from './friendFeedWeibo';
import {refreshFriendWeibo} from './friendFeedRefresh';
import {prepareFriendFeedEmotionTask} from './friendFeedEmotion';
import {friendUserInbox} from './friendFeedInbox';
import {setProxyWorkerUrlOverride} from './proxyWorker';
import type {CharacterProfile} from '../types';

const a={id:'ios-a',name:'小白',memories:[]} as unknown as CharacterProfile;
const session=()=>({version:2,origin:window.location.origin,kind:'account',uid:'123456',expires:Date.now()+60000,cookies:[{name:'SUB',value:'cookie',domain:'weibo.com',path:'/',hostOnly:false}]});
const connect=()=>{const s=session();sessionStorage.setItem('sully:weibo-session:v2',JSON.stringify({id:'c',proxy:'https://proxy.test',uid:'123456',session:s,expires:s.expires}));};
const post={platform:'weibo',accountId:'123456',externalId:'111111',url:'https://weibo.com/123456/111111',author:'原账号',text:'微博里的咖啡日记',publishedAt:Date.now()-10000,fetchedAt:Date.now(),truncated:false};
let circle:string;

beforeEach(async()=>{
    flags.weibo=true;vi.restoreAllMocks();localStorage.clear();sessionStorage.clear();setProxyWorkerUrlOverride('https://proxy.test');
    await DB.deleteDB();await DB.saveCharacter(a);await DB.saveUserProfile({name:'小明'} as any);
    circle=await saveFriendCircle({name:'客厅',description:'',memberIds:[a.id],realContentEnabled:true});
    // 网页版：绑定微博并同步一条，作为「导入的备份」。
    connect();await saveWeiboBinding(a.id,'123456');
    vi.stubGlobal('fetch',vi.fn().mockResolvedValueOnce(Response.json({session:session(),posts:[post],nextPage:null})));
    await syncWeibo(circle,a.id);vi.unstubAllGlobals();
});
afterEach(()=>{vi.restoreAllMocks();vi.unstubAllGlobals();setProxyWorkerUrlOverride(null);flags.weibo=true;});

it('网页版里已绑定的微博帖子照常可见、可读',async()=>{
    const feed=await readFriendFeed();
    expect(feed.posts).toHaveLength(1);expect(syncedPostEnabled(feed,feed.posts[0])).toBe(true);
    expect(friendPostsForCharacter(feed,a.id)).toHaveLength(1);
    expect(readWeiboConnection()?.uid).toBe('123456');
    const task=(await prepareFriendFeedEmotionTask(a.id,()=>0))!;
    expect(task.prompt).toContain('微博里的咖啡日记');expect(task.prompt).toContain('绑定给角色的微博动态');
});

it('iOS 包里已绑定的微博判定为未接入：不显示、不给角色读、不进提示词，数据原样保留',async()=>{
    const before=JSON.stringify(await readFriendFeed());
    flags.weibo=false;
    const feed=await readFriendFeed();
    expect(feed.weiboBindings?.[0]).toMatchObject({ownerId:a.id,uid:'123456',enabled:true});
    expect(syncedPostEnabled(feed,feed.posts[0])).toBe(false);
    expect(friendPostsForCharacter(feed,a.id)).toHaveLength(0);
    expect(friendUserInbox(feed)).toHaveLength(0);
    // 会话留在 sessionStorage 里也视为未连接，并且不被清掉。
    expect(readWeiboConnection()).toBeUndefined();expect(sessionStorage.getItem('sully:weibo-session:v2')).not.toBeNull();
    const task=(await prepareFriendFeedEmotionTask(a.id,()=>0))!;
    expect(task.prompt).not.toContain('微博里的咖啡日记');expect(task.prompt).not.toContain('绑定给角色的微博动态');
    expect(task.prompt).not.toContain('绑定微博是 RP 身份映射');
    expect(JSON.stringify(await readFriendFeed())).toBe(before);
});

it('iOS 包里不发任何微博请求，刷新也不尝试同步已开启的绑定',async()=>{
    flags.weibo=false;const fetcher=vi.fn();vi.stubGlobal('fetch',fetcher);
    await expect(fetchWeibo('profile')).rejects.toThrow();
    await expect(startWeiboLogin()).rejects.toThrow('不提供微博');
    await expect(syncWeibo(circle,a.id)).rejects.toThrow();
    const status=vi.fn();
    expect(await refreshFriendWeibo(status)).toEqual({warnings:[],message:'',attempted:0,completed:0});
    expect(status).not.toHaveBeenCalled();expect(fetcher).not.toHaveBeenCalled();
});

it('iOS 包里打开哔哔不会把挂在微博帖子上的接话任务标记结束，回到网页版任务还在',async()=>{
    // 网页版：用户在微博帖子下评论，留下一条待接话的任务。
    const postId=(await readFriendFeed()).posts[0].id;
    await commentOnFriendPost(postId,'小明','好喝吗',undefined,()=>0);
    const before=await readFriendFeed();
    expect(before.replyJobs?.some(j=>j.postId===postId&&!j.done)).toBe(true);
    flags.weibo=false;
    await prepareFriendFeedEmotionTask(a.id,()=>0);
    expect(JSON.stringify(await readFriendFeed())).toBe(JSON.stringify(before));
});
