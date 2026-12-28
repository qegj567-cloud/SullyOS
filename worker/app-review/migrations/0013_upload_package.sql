-- 送审时从包里读出来、通过时要用的内容，JSON：指纹、manifest、代码指纹、图标的格式（没有图标是 null）。图标本体在 R2 的 uploads/<编号>/icon。
-- 通过时只核对 files 里的哈希，不再解包。加这一列之前提交的没有这个值，不能通过，需重新送审。
ALTER TABLE uploads ADD COLUMN package_info TEXT;
