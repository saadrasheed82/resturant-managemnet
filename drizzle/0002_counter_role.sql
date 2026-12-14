-- Waiter and cashier are merged into one Counter role (D-16).
UPDATE "staff" SET "role" = 'COUNTER' WHERE "role" IN ('WAITER', 'CASHIER');
