/** Remove the entire envelope before interpreting any other actions or rendering a notification. */
export function extractContractDirectives(input: string) {
    const actions: {fields:string; index:number; tag:string}[] = [];
    const text = input.replace(/\[\[ACTION:CONTRACT\s*\|([\s\S]*?)(\]\]|$)/gi,
        (tag, fields:string, closed:string, index:number) => {
            if (closed) actions.push({fields:fields.trim(),index,tag});
            return '';
        });
    return {text,actions};
}
