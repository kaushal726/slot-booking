-- One Gmail belongs to one venue account, as owner or staff, across every product.
CREATE UNIQUE INDEX shop_members_one_account ON shop_members(email);
