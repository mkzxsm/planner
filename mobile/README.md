# Planner для Android

Той самий інтерфейс, що й на ПК (`../index.html`, `../css`, `../js`), загорнутий у [Capacitor](https://capacitorjs.com).
На телефоні нагадування — справжні системні сповіщення: приходять, навіть коли програма закрита,
і переживають перезавантаження телефона.

## Збирання APK

Потрібні Node.js, JDK 21 і Android SDK (platform 37, build-tools 37).

```bash
cd mobile
npm install
npm run sync                       # копіює веб-частину в android/
cd android && ./gradlew assembleRelease
```

Готовий файл: `android/app/build/outputs/apk/release/app-release.apk`.

### Підпис

Release-збірка підписується ключем з `~/Android/planner-release.properties`:

```
storeFile=/шлях/до/planner-release.jks
storePassword=…
keyAlias=planner
keyPassword=…
```

Інше розташування файлу можна вказати змінною `PLANNER_SIGNING`.
**Ключ треба зберегти:** оновлення встановлюється поверх старої версії лише тоді, коли воно підписане тим самим ключем.

## Встановлення на телефон

Скиньте APK на телефон (месенджер, кабель, хмара) і відкрийте його. Android попросить дозволити
встановлення з цього джерела. Під час першого нагадування програма попросить дозвіл на сповіщення.
