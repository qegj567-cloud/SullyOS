import { expect, it } from 'vitest';
import { cleanErrorStack, errorDetails, formatUnknownError, httpStatusAction, matchErrorRoute, requestErrorAdvice, selfCheck, textErrorAdvice, type ErrorRoutes } from './errorSelfCheck';

const c = (name: string, baseUrl: string, model='m') => ({name,config:{baseUrl,model}});
it('matches paths, changed domain suffixes and redirected hosts without trusting generic prefixes', () => {
    const primary=c('主 API','https://api.mooncat.cn/v1');
    const other=c('副 API','https://api.other.org/v1');
    const match=(...urls:string[])=>matchErrorRoute(urls,[primary,other]);
    expect(match('https://api.mooncat.cn/v1/chat/completions?token=secret')).toEqual({name:'主 API',host:'api.mooncat.cn',possible:false});
    expect(match('https://mooncat.net/v2/messages')).toMatchObject({name:'主 API',possible:true});
    expect(match('https://mooncat.net/v1','https://api.other.org/v1')).toMatchObject({name:'副 API',possible:false});
    expect(match('https://api.unrelated.org')).toBeUndefined();
    expect(matchErrorRoute(['https://mooncat.net'],[primary,c('other','https://mooncat.tw')])).toBeUndefined();
});
it('identifies a unique preset by model and does not invent a preset when co-hosted routes tie',()=>{
    const routes=[c('A','https://shared.example/v1','m1'),c('B','https://shared.example/v1','m2')].map(v=>({...v,preset:true}));
    expect(matchErrorRoute(['https://shared.example/v1/messages'],routes,'m2')?.name).toBe('B');
    expect(matchErrorRoute(['https://shared.example/v1/messages'],routes)?.name).toBe('你的 API');
});
it('distinguishes truncated replies, malformed model text, HTML responses and exhausted weather sources',()=>{
    expect(textErrorAdvice('记忆提取输出被截断')?.title).toContain('截断');
    expect(textErrorAdvice('记忆提取未返回有效 JSON')?.title).toContain('格式有误');
    expect(textErrorAdvice('API返回了HTML而非JSON')?.action).toContain('服务商');
    expect(textErrorAdvice('Failed to fetch weather:')?.action).toContain('12 小时');
});
it('区分服务商下载文件收到 403 与直接认证或一般网关错误，不在建议中显示外链',()=>{
    const cfg=c('main','https://example.test/v1').config;
    const routes={apiConfig:cfg,characters:[],apiPresets:[],memoryPalaceConfig:{embedding:cfg,rerank:cfg,lightLLM:{...cfg,baseUrl:''}}};
    const check=(status:number,body:string,purpose='聊天回复')=>requestErrorAdvice(routes,cfg.baseUrl+'/chat/completions','',status,body,'m',{purpose});
    const body=JSON.stringify({error:{message:"get file data from 'https://private.test/secret' failed: failed to download file, status code: 403 (request id: private-id)"}});
    const result=check(500,body);
    expect(result?.title).toContain('聊天回复：主 API');
    expect(result?.title).toContain('下载外链文件被拒绝（403）');
    expect(result?.action).toContain('角色分配');
    expect(JSON.stringify(result)).not.toContain('private');
    expect(check(502,body,'识图')?.action).not.toContain('表情');
    expect(check(401,body)?.action).toContain('Key');
    expect(check(500,'upstream status code: 403')?.title).toContain('请求失败');
    expect(check(500,body.replace('403','404'))?.title).toContain('请求失败');
});

it('scopes SiliconFlow guidance to palace operations and recognizes known balance errors',()=>{
    const cfg=c('main','https://api.siliconflow.cn/v1').config;
    const routes={apiConfig:cfg,characters:[],apiPresets:[],memoryPalaceConfig:{embedding:cfg,rerank:cfg,lightLLM:{...cfg,baseUrl:''}}} as ErrorRoutes;
    expect(requestErrorAdvice(routes,cfg.baseUrl+'/embeddings','',402)?.action).toContain('硅基流动账号的余额');
    expect(requestErrorAdvice(routes,cfg.baseUrl+'/chat/completions','',401)?.title).toContain('主 API');
    expect(textErrorAdvice('[记忆宫殿·硅基流动]', 'Embedding API error 401')?.action).toContain('Key');
});
// 识图、情绪、心象翻译这些副 API 常和主对话同一家中转、同一把 Key；它们报错时不能被认成主对话那套预设。
it('副 API 报错时按模型认出副 API，不算到同服务商的主对话预设头上',()=>{
    const main={baseUrl:'https://api.fuka.win/v1',apiKey:'k',model:'[故人情]gemini-3.8-flash'};
    const routes={
        apiConfig:{...main,visionApi:{enabled:true,baseUrl:main.baseUrl,apiKey:'k',model:'[Agy量]gemini-3.8-flash'}},
        characters:[],
        apiPresets:[{id:'p',name:'芙卡',config:main}],
        memoryPalaceConfig:{embedding:main,rerank:main,lightLLM:{...main,baseUrl:''}},
    } as unknown as ErrorRoutes;
    const title=requestErrorAdvice(routes,main.baseUrl+'/chat/completions','',503,'','[Agy量]gemini-3.8-flash',undefined,{Authorization:'Bearer k'})?.title;
    expect(title).toContain('识图 API');
    expect(title).not.toContain('芙卡');
    expect(requestErrorAdvice(routes,main.baseUrl+'/chat/completions','',503,'',main.model,undefined,{Authorization:'Bearer k'})?.title).toContain('芙卡');
});
it('keeps the error message in front of a Safari-style stack and names a corrupt backup in plain words',()=>{
    const safari=Object.assign(new Error('损坏的备份包：stores/messages.003.json'),{stack:'@https://x/main.js:2683:14064\nasync h@https://x/a.js:1:2193'});
    expect(errorDetails(safari).startsWith('损坏的备份包：stores/messages.003.json\n')).toBe(true);
    expect(errorDetails(safari)).toContain('main.js:2683');
    const chrome=new Error('boom');
    expect(errorDetails(chrome)).toBe(chrome.stack);
    expect(errorDetails('纯文本')).toBe('纯文本');
    expect(textErrorAdvice('导入失败',errorDetails(safari))?.title).toBe('此备份文件已损坏');
    expect(textErrorAdvice('云端恢复失败','恢复失败: IndexedDB transaction aborted')?.action).toContain('停留在此页面');
    expect(textErrorAdvice('保存失败','IndexedDB transaction aborted')).toBeUndefined();
});

it('formats non-Error objects, DOM events, MediaError, FastAPI arrays and Error.cause without [object Object]', () => {
    expect(formatUnknownError(null, '兜底文案')).toBe('兜底文案');
    expect(formatUnknownError(undefined, '兜底文案')).toBe('兜底文案');
    expect(formatUnknownError({ code: 4, message: 'DEMUXER_ERROR_COULD_NOT_OPEN' })).toContain('音频源不可用或格式不支持');
    expect(formatUnknownError({ type: 'error', target: { tagName: 'IMG', src: 'data:image/png;base64,AAAA' } })).toContain('资源或读写事件失败 (error · <img> data:image/png;base64,<inline');
    expect(formatUnknownError({ code: 'PGRST301', message: 'JWT expired', hint: 'Renew token' })).toBe('JWT expired [PGRST301] · 提示: Renew token');
    expect(formatUnknownError({ detail: [{ loc: ['body', 'voice_id'], msg: 'Field required' }] })).toContain('body.voice_id: Field required');
    expect(formatUnknownError({ base_resp: { status_code: 1004, status_msg: 'insufficient balance' } })).toBe('insufficient balance [1004]');

    const rootCause = new TypeError('connect ETIMEDOUT');
    const wrapped = new Error('请求上游失败', { cause: rootCause });
    expect(formatUnknownError(wrapped)).toBe('请求上游失败 (cause: connect ETIMEDOUT)');
    expect(errorDetails(wrapped)).toContain('Caused by:');

    const noisyStack = [
        'Error: boom',
        '    at MyComp (https://friedsully.com/assets/build/Chat-abc.js:10:20)',
        '    at a1 (https://friedsully.com/assets/build/vendor-react-1a2b3c.js:1:100)',
        '    at a2 (https://friedsully.com/assets/build/vendor-react-1a2b3c.js:1:200)',
        '    at a3 (https://friedsully.com/assets/build/vendor-react-1a2b3c.js:1:300)',
        '    at Root (https://friedsully.com/assets/build/main-9f8e7d.js:5:10)',
    ].join('\n');
    const cleaned = cleanErrorStack(noisyStack);
    expect(cleaned).toContain('... (已折叠 3 行框架内部调用)');
    expect(cleaned).not.toContain('vendor-react-1a2b3c.js');

    // 循环引用与抛异常的访问器不会导致报错格式化自身崩溃，errorDetails 自动脱敏中转令牌
    const cyclic: any = {};
    cyclic.error = cyclic;
    expect(formatUnknownError(cyclic, '循环兜底')).toBe('循环兜底');
    const hostile = Object.defineProperty({}, 'message', { get() { throw new Error('getter trap'); } });
    expect(formatUnknownError(hostile, '访问器兜底')).toBe('访问器兜底');
    const leakErr = new Error('request failed: https://amsg-relay.friedsully.com/t/secret_relay_token_1234567890/w.workers.dev/debug?key=sk-123');
    const details = errorDetails(leakErr);
    expect(details).not.toContain('secret_relay_token_1234567890');
    expect(details).not.toContain('sk-123');
    expect(details).toContain('<redacted>');

    // 含有非 ISO-8859-1 字符（如误粘全角引号/空格）的请求头不会让 requestErrorAdvice 自身崩溃
    const cfg = c('main', 'https://api.mooncat.cn/v1').config;
    const routes = {
        apiConfig: { ...cfg, apiKey: 'sk-test“中文引号”' },
        characters: [],
        apiPresets: [],
        memoryPalaceConfig: { embedding: cfg, rerank: cfg, lightLLM: { ...cfg, baseUrl: '' } },
    } as ErrorRoutes;
    expect(() => requestErrorAdvice(routes, cfg.baseUrl + '/chat/completions', '', 0, '', 'm', undefined, {
        Authorization: 'Bearer sk-test“中文引号”',
    })).not.toThrow();

    // 自定义 toString 返回 'undefined' 时仍优先提取结构化 message；loc 含对象段不产出 [object Object]
    expect(formatUnknownError({ message: '真实错误原因', toString: () => 'undefined' })).toBe('真实错误原因');
    expect(formatUnknownError([{ loc: ['body', { nested: true }, 'input'], msg: 'Invalid field' }])).toBe('body.input: Invalid field');
});

// 报错只剩文字时靠这几种说法归类；左边是现在的说法，右边是旧记录和没更新的 Worker 里的
it('模型回复格式有误的各种说法都归到同一条建议', () => {
    for (const text of [
        'LLM 未返回可用的艺人信息，可能是返回格式有误',
        '评估模型的输出格式有误，无法解析，可更换评估模型后重试',
        '模型返回的内容格式有误。请重试。',
        '模型返回的章节格式无法解析。请重试，或更换模型。',
        '模型未返回完整 JSON 数组', '模型返回的内容无法解析。请重试，或更换模型。', '模型回复格式不完整，未保存',
        '模型未按剧本格式回复', '模型没有按剧本格式回复。请重试。',
        '模型回复中未找到 JSON', '模型回复里找不到 JSON',
        '模型回复格式错误', '模型返回的格式不对', '模型没有返回完整 JSON 数组',
    ]) expect(textErrorAdvice(text)?.title, text).toContain('格式有误');
    // 说的是模型文件或模型列表，不是模型的回复
    for (const text of ['模型列表为空或格式不兼容', '切换模型格式失败', '模型包内未找到 model3.json，请重新导入。']) expect(textErrorAdvice(text), text).toBeUndefined();
});

// iOS 安装包里没有浏览器，打不开本地数据时不能叫人去「保留浏览器数据」。
it('iOS 安装包里的本地数据报错不提浏览器', () => {
    const ios = textErrorAdvice('Internal error opening backing store for indexedDB.open.', '', true);
    expect(ios?.title).toBe('系统暂时无法打开本地数据');
    expect(`${ios?.title}${ios?.action}`).not.toMatch(/浏览器|扩展|无痕/);
    const viaSelfCheck = selfCheck({ id: 'x', timestamp: 0, type: 'error', source: 'App', message: 'indexedDB.open failed', detail: '' } as any, true);
    expect(`${viaSelfCheck.title}${viaSelfCheck.action}`).not.toMatch(/浏览器/);
    expect(textErrorAdvice('Internal error opening backing store for indexedDB.open.')?.action).toBe('请先保留浏览器数据，重启设备后再打开糯米机。');
});
// 额度太小时原样重试没用，自检要指向输出上限设置；新规则排在通用「被截断」前面
it('达到输出上限没写出正文时，建议调大最大生成 Token 或调低思考', async () => {
    const { outputLimitMessage, outputLimitMessageFixed } = await import('./outputLimit');
    const hit = textErrorAdvice(outputLimitMessage());
    expect(hit?.title).toContain('输出上限（max_tokens）太小');
    expect(hit?.action).toContain('最大生成 Token');
    expect(hit?.action).toContain('向我们反馈');
    expect(textErrorAdvice('未生成正文：模型在写出正文前已用完输出额度')?.title).toContain('输出上限');
    const fixed = textErrorAdvice(outputLimitMessageFixed(4000));
    expect(fixed?.action).toContain('向我们反馈');
    expect(fixed?.action).not.toContain('最大生成 Token');
    const truncated = textErrorAdvice('finish_reason=length');
    expect(truncated?.title).toContain('截断');
    expect(truncated?.action).not.toBe('请重新生成一次。');
    expect(truncated?.action).toContain('最大生成 Token');
});
it('输出上限太大被接口拒绝时说清要调小；参数名不支持、思考额度冲突和上下文超长不归这里', () => {
    expect(httpStatusAction(400, 'max_tokens: 1000000 > 64000, which is the maximum allowed number of output tokens')).toContain('调小「最大生成 Token」');
    expect(httpStatusAction(400, 'Unable to submit request because it has a maxOutputTokens value of 1000000')).toContain('调小「最大生成 Token」');
    expect(httpStatusAction(400, "Unsupported parameter: 'max_tokens' is not supported with this model. Use 'max_completion_tokens' instead.")).not.toContain('调小');
    expect(httpStatusAction(400, '`max_tokens` must be greater than `thinking.budget_tokens`')).not.toContain('调小');
    expect(httpStatusAction(400, "This model's maximum context length is 8192 tokens, max_tokens is 4000")).toContain('上下文');
    expect(httpStatusAction(400, 'invalid request')).not.toContain('调小');
});

it('服务商嫌输出上限太大：协同的请求指向「单次最大输出」，原生接口不建议清空', () => {
    const body = 'max_tokens: 64000 > 32000, which is the maximum allowed number of output tokens';
    const routes = (baseUrl: string) => ({
        apiConfig: { baseUrl, apiKey: 'k', model: 'm' }, apiPresets: [], characters: [],
        memoryPalaceConfig: { lightLLM: { baseUrl: '', model: '' }, embedding: { baseUrl: '', model: '' }, rerank: { baseUrl: '', model: '' } },
    }) as any;
    const action = (baseUrl: string, meta: object) => requestErrorAdvice(routes(baseUrl), `${baseUrl}/chat/completions`, '', 400, body, 'm', { purpose: '协同角色发言', ...meta })!.action;
    const openai = action('https://relay.example/v1', { outputLimitOwner: 'collaboration' });
    expect(openai).toContain('「单次最大输出」改为 8000');
    expect(openai).toContain('清空此项');
    const native = action('https://relay.example/v1/messages', { outputLimitOwner: 'collaboration' });
    expect(native).toContain('「单次最大输出」改为 8000');
    expect(native).not.toContain('清空');
    expect(action('https://relay.example/v1', {})).toContain('调小「最大生成 Token」');
});
