# Сервер синхронізації Planner

Cloudflare Worker + Durable Object. Працює на безкоштовному тарифі Cloudflare.

Сервер нічого не знає про вміст: пристрої шифрують дані кодом синхронізації (AES-GCM),
а сюди надсилають лише хеш коду й зашифрований блоб. Кожна група синхронізації — окремий
Durable Object, тож перевірка версії й запис атомарні: одночасні зміни з двох пристроїв не губляться,
а зливаються на клієнті.

## Розгортання (один раз)

```bash
cd sync-server
npm install
npx wrangler login      # відкриє браузер для входу в Cloudflare (акаунт безкоштовний)
npx wrangler deploy
```

Wrangler виведе адресу на кшталт `https://planner-sync.<ваш-піддомен>.workers.dev`.
Впишіть її в `js/config.js` (`syncServer`), перевстановіть програму на ПК і перезберіть APK.

## Локальна перевірка

```bash
npx wrangler dev        # http://127.0.0.1:8787
```

## API

| Запит | Відповідь |
|---|---|
| `GET /v1/sync/<id>` | `{ version, data }` (`data = null`, якщо порожньо) |
| `PUT /v1/sync/<id>` з `{ base, data }` | `{ version }`, або `409 { version, data }`, якщо `base` застарів |

`<id>` — 64 hex-символи (SHA-256), `data` — рядок до 2 МБ.
