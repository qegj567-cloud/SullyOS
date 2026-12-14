import { trackEvent } from './analytics';

export function recordPictureScan(result: 'done'|'empty'|'failed'|'cancelled') {
    if(result==='failed')trackEvent('空间管家扫描',{结果:'失败',原因:'本机读取'});
    else if(result==='cancelled')trackEvent('空间管家扫描',{结果:'中止',原因:'离开或取消'});
    else if(result==='done'||result==='empty')trackEvent('空间管家扫描',{结果:result==='done'?'有图片':'无图片'});
}
export function recordPictureFilter(filter:string) {
    const label=({all:'全部',suggest:'建议查看',missing:'已失效',favorite:'收藏保护',app:'应用',owner:'角色',order:'排序',same:'同图位置'} as const);
    if(Object.hasOwn(label,filter))trackEvent('空间管家筛选',{方式:label[filter as keyof typeof label]});
}
export function recordPictureClean(result:'done'|'deferred'|'failed'|'skipped'|'partial',recommended:boolean) {
    const 范围=recommended===true?'仅建议':'手动选择';
    if(result==='failed')trackEvent('空间管家清理',{范围,结果:'失败',原因:'本机读写'});
    else if(result==='skipped')trackEvent('空间管家清理',{范围,结果:'有跳过',原因:'保护或记录变化'});
    else if(result==='partial')trackEvent('空间管家清理',{范围,结果:'有跳过',原因:'音乐封面写入'});
    else if(result==='deferred')trackEvent('空间管家清理',{范围,结果:'完成',原因:'文件保留或等待回收'});
    else if(result==='done')trackEvent('空间管家清理',{范围,结果:'完成'});
}
