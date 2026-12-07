# Example (excerpt)

This is an excerpt from a real walkthrough. It shows the intro, steps 1, 5, 6 and 9 of a 14-step
document. Steps 2 to 4 (money movement creation, collection, Modulr transfer) are cut, so step 5's
diagram starts from where step 4 left it. "Where it branches" is shown in full.

````markdown
# How it works: Stock buy order via MME (non-EMI)

## Traced from

Written on 2026-11-05.

| repository        | commit     | commit date | branch | uncommitted changes |
|-------------------|------------|-------------|--------|---------------------|
| `services/app`    | 16d46e70e4 | 2026-10-29  | master | no                  |
| `services/mme`    | ff0b0f3c   | 2026-11-03  | main   | no                  |
| `services/ledger` | 9db4c73    | 2026-10-09  | main   | yes                 |

## What this covers

This is the **happy path** (no errors, no retries, no cancellations) of:

- a **non-recurring** (one-off) stock **buy** order

- paid from the user's **primary account** (not an instant deposit, not a gift account)

- for a **non-EMI** user, meaning their money sits at **Modulr** (not JPM / banking-rails)

- where the money moves through **MME**, the money-movement-engine

The running example: a GBP user buys **£100** of **AAPL** (a USD stock) while the US market is
open. The trade fee is **£1**, the FX client rate is **1.25 USD/GBP**, and Alpaca fills the order
at **$247.75/share**.

## Services

Modules of the monolith (`services/app/plum/<module>`) are treated as separate services.

- `app`: The user's mobile app

- `investment`: The monolith's `investment` module. Owns buy orders and talks to Alpaca

- `mme`: The money-movement-engine (`services/mme`). Orchestrates money movements and keeps the
  ledger in sync

- `ledger`: The ledger service (`services/ledger`)

- `transfer`: The monolith's `transfer` module

- `accounts`: The monolith's `accounts` module. Owns `transaction` rows and talks to Modulr

- `modulr`, `alpaca`: Providers

- `pending-orders-cron`: Kubernetes cron job

The arrows mean one of: an HTTP API call, a webhook, or a Celery/RabbitMQ message (the broker is
not drawn).

## Conventions

- IDs are shown as readable strings (`order-1`, `mm-1`, `acc-1`). In the database they are UUIDs.

- Timestamps are written `t1`, `t2`, ...

- Only fields that matter to the flow are shown.


## Steps

1. The user confirms the order and `investment` creates a buy order

2. `investment` asks `mme` to create a money movement, and `mme` reserves the funds in `ledger`

3. `investment` asks `mme` to collect the money, and `mme` asks `transfer` to move it to the
   outbound clearing account

4. `accounts` moves £100 at Modulr from the user's account to the outbound account

5. Modulr confirms, and `accounts` → `transfer` → `mme` mark the money as collected

6. `investment` receives "collected", marks the order as reserved and moves the trade fee to
   revenue

7. `investment` books a GBP → USD conversion with `fx`, which books it at Airwallex

8. `investment` places the order at Alpaca

9. The order fill is picked up from Alpaca

10. `investment` asks `mme` to settle, and `mme` settles the reservation in `ledger`

11. `mme` tells `investment` the movement is settled, and the order is completed

12. (Next day, 06:30) the payout cron sends the GBP from the outbound account to Airwallex

13. Airwallex receives the GBP, executes the conversion and tells `fx` it settled

14. (Next day, 10:05) the external payment cron sends the USD from Airwallex to Alpaca

---

# Step 1: The user confirms the order and `investment` creates a buy order

## Interaction diagram

```
app -> investment
```

## Database changes

```
`monolith` service, `investment_buy_order` table:
| field                 | value           |
|-----------------------|-----------------|
| id                    | order-1         |
| status                | created         |
| amount                | 100.00          |
| currency              | GBP             |
| symbol                | AAPL            |
| funding_instrument_id | acc-1           |
| banking_provider_name | modulr          |
| meta['user_id']       | user-1          |
| meta['trade_fee']     | 1.00            |
```

## Notes

- The endpoint is `POST /v1/stocks/order` (`plum/investment/api/stocks.py::create_stock_order`). A
  buy with `periodicity` missing or `ONE_OFF` goes to `buy_order.py::create_buy_stock_order`.

- It also estimates `estimated_units = 0.5`. This value is held in memory only, not saved. The next
  step uses it.

- A `stock_order_best_execution` row is also written (for regulatory reporting). We leave it out of
  this doc.

---

# Step 5: Modulr confirms, and `accounts` → `transfer` → `mme` mark the money as collected

## Interaction diagram

```diff
 app -> investment -> mme -+-> ledger
-                          +-> transfer -> accounts -> modulr
+                          +-> transfer -> accounts -> modulr …
+… modulr -> accounts -> transfer -> mme
```

## Database changes

```diff
 `monolith` service, `transaction` table:
 | field          | value             |
 |----------------|-------------------|
 | id             | txn-1             |
-| status         | pending           |
+| status         | succeeded         |
```

```diff
 `mme` service, `money_movement` table:
 | field                  | value              |
 |------------------------|--------------------|
 | id                     | mm-1               |
-| status                 | COLLECTION_STARTED |
+| status                 | COLLECTED          |
 | collection_transfer_id | tr-1               |
```

## Notes

- `modulr -> accounts` is the `modulr_payout` webhook (`plum/accounts/webhooks/modulr.py`).
  `accounts` marks `txn-1` as succeeded and emits `event.transaction.succeeded`.

- `transfer` marks the leg as succeeded and notifies `mme` in two ways:
  `treasury.app.money-movement.collection.succeeded` and `event.transfer.succeeded`. Whichever
  arrives first moves the movement to `COLLECTED`; the other one only logs.

- The ledger doesn't change. The reservation from step 2 is still open.

---

# Step 6: `investment` receives "collected", marks the order as reserved and moves the trade fee to revenue

## Interaction diagram

```diff
 app -> investment -> mme -+-> ledger
                           +-> transfer -> accounts -> modulr …
-… modulr -> accounts -> transfer -> mme
+… modulr -> accounts -> transfer -> mme -> investment -> accounts -> modulr
```

## Database changes

```diff
 `monolith` service, `investment_buy_order` table:
 | field                            | value    |
 |----------------------------------|----------|
 | id                               | order-1  |
-| status                           | created  |
+| status                           | reserved |
+| reserved_at                      | t1       |
 | meta['transfer_id']              | tr-1     |
+| meta['trade_fee_transaction_id'] | txn-2    |
```

```diff
 `monolith` service, `transaction` table:
 | id    | type              | source_id    | destination_id | amount | status    |
 |-------|-------------------|--------------|----------------|--------|-----------|
 | txn-1 | internal_transfer | acc-1        | outbound-gbp   | 100.00 | succeeded |
+| txn-2 | internal_transfer | outbound-gbp | revenue-gbp    | 1.00   | succeeded |
```

## Notes

- `investment` consumes the Celery task `treasury.mme.money-movement.collected.celery.v1`
  (`plum/investment/worker/money_movement/mme_events.py::money_movement_collected`).

- Steps 6, 7 and 8 all run one after the other inside this single Celery task.

- `txn-2` is only _created_ here. It is submitted at the end of the task, after the Alpaca order in
  step 8. To keep things short, we show it as `succeeded`.

---

# Step 9: The order fill is picked up from Alpaca

## Interaction diagram

```diff
 app -> investment -> mme -+-> ledger
                           +-> transfer -> accounts -> modulr …
 … modulr -> accounts -> transfer -> mme -> investment -+-> accounts -> modulr
                                                        +-> fx -> airwallex
                                                        +-> alpaca
+pending-orders-cron -> investment -> alpaca
```

## Database changes

```diff
 `monolith` service, `investment_buy_order` table:
 | field             | value     |
 |-------------------|-----------|
 | id                | order-1   |
 | status            | submitted |
 | external_order_id | alp-1     |
+| filled_at         | t3        |
+| filled_qty        | 0.4995    |
+| filled_avg_price  | 247.75    |
```

## Notes

- `plum/investment/cronjobs/stocks/handle_pending_orders.py` runs every 5 minutes (`*/5 * * * *`)
  and queues `task.investment.handle_submitted_stock_order` for every order that has been
  `submitted` for more than 5 minutes.

- **The order stays `submitted`**. `money_movement_id` is set, so instead of completing the order
  it asks `mme` to settle (step 10).

---

# Where it branches

These are the forks this walkthrough does not follow. They are listed from reconnaissance and not
traced further.

- Step 1, `periodicity` is set and not `ONE_OFF` (`plum/investment/api/stocks.py:274`): a recurring
  order is created and its first execution runs through the recurring order executor.

- Step 1, the user is EMI (`plum/investment/action/money_movement.py:22`): the order always goes
  through MME, and `mme` collects through `ledger` (route `LEDGER`) instead of asking `transfer` to
  move the money at Modulr.

- Step 3, the funding instrument is a funding source (`plum/investment/action/stock_trading/buy_order.py:531`):
  an instant deposit, collected through TrueLayer (MME route `PAYMENT_RAILS`).

- Step 2, the MME flags are off (`plum/investment/action/stock_trading/buy_order.py:536`): the
  legacy path. `investment` moves the trade fee and the funds to the outbound account itself, then
  books FX and places the Alpaca order inside the API request.
````
