---
brief: Polska prezentacja AEGIS oparta na aktualnym kodzie, z notatkami i źródłami slajdów.
tags: [presentation, aegis, ai, privacy, architecture]
---

# AEGIS — prezentacja systemu

[Prezentacja PDF — 22 slajdy](presentations/aegis-presentation-pl.pdf)

Stan źródeł: commit `ed95e6e`. Język: polski. Układ: 16:9.
Prezentacja opisuje bieżący prototyp i wyraźnie oznaczone plany.
Podstawa: analiza dokumentacji i kodu, bez nowego uruchomienia usług,
modeli, testów aplikacji lub wywołań dostawcy AI. Podane wyniki testów
są historycznymi zapisami w dokumentacji, nie wynikiem tej sesji.
Wszystkie przykłady danych w prezentacji są fikcyjne.

## Jak używać

PDF zawiera tekst wektorowy, osadzone czcionki i schematy; można go wyświetlać
pełnoekranowo. Poniżej zapisano treść, notatki prelegenta i pliki źródłowe dla
każdego slajdu. Materiał obejmuje produkt, ochronę treści, narzędzia agenta,
dokumenty, moduły biznesowe, architekturę, operacje i granice akceptacji.
To dokumentacja prezentacji, a nie instrukcja uruchomienia demonstratora RED.

## Slajd 01 — AEGIS

**Status:** Kod / implementacja.

### Treść slajdu

- Zachowaj kontekst. / Chroń informacje poufne.
- Agent AI dla firm i administracji, z lokalną kontrolą treści i dostępem zgodnym z uprawnieniami.
- Share the meaning, not the secrets.  /  Prezentacja aktualnego prototypu

### Notatki prelegenta

Tytuł i hasło pochodzą z bieżącej identyfikacji AEGIS. Rozwinięcie: Adaptive Enterprise Gateway for Information Sanitization. PoC oznacza etap prototypu; nie deklarujemy pełnej platformy enterprise ani potwierdzonej gotowości produkcyjnej.

### Podstawa w repozytorium

- [README.md](../README.md)
- [apps/web/messages/pl/home.json](../apps/web/messages/pl/home.json)
- [docs/0209-aegis-product.md](../docs/0209-aegis-product.md)

## Slajd 02 — AI potrzebuje wiedzy. Organizacja potrzebuje kontroli.

**Status:** Kontekst produktu.

Punkt wyjścia dla zespołów pracujących z dokumentami i poufnymi informacjami.

### Treść slajdu

- WIEDZA
- Rozproszone informacje
- Dokumenty, dane i rozmowy powinny tworzyć użyteczny kontekst pracy.
- DOSTĘP
- Różne uprawnienia
- Dostęp do zasobu nie oznacza automatycznie zgody na przekazanie go do AI.
- DZIAŁANIE
- Skutki wymagają zgody
- Odpowiedź modelu i wykonanie operacji biznesowej potrzebują odrębnej kontroli.

### Notatki prelegenta

Firmy i urzędy to zamierzony kontekst produktu wskazany przez właściciela. Scenariusze i oczekiwane korzyści nie są wynikami badania rynku ani pomiarem oszczędności.

### Podstawa w repozytorium

- [README.md](../README.md)
- [docs/0209-aegis-product.md](../docs/0209-aegis-product.md)

## Slajd 03 — Jedna platforma, sześć obszarów odpowiedzialności

**Status:** Kod / implementacja.

Interfejs i backend łączą pracę użytkownika z kontrolą danych oraz obsługą operacyjną.

### Treść slajdu

- 01
- Tożsamość
- Logowanie, role, właściciel zasobu.
- 02
- Agent Claude
- Czat i ograniczona pętla narzędzi.
- 03
- Ochrona treści
- Lokalne modele i maskowanie.
- 04
- Dokumenty i dane
- Pliki, wersje, produkty i tagi.
- 05
- Kontrola działań
- Klasyfikacja i zgody człowieka.
- 06
- Operacje
- Kolejka, monitoring, konfiguracja.

### Podstawa w repozytorium

- [README.md](../README.md)
- [apps/web/src/config/navigation.ts](../apps/web/src/config/navigation.ts)
- [packages/database/prisma/schema.prisma](../packages/database/prisma/schema.prisma)

## Slajd 04 — Lokalne sprawdzenie poprzedza zewnętrzne AI

**Status:** Kod / implementacja.

Local-first opisuje przetwarzanie i storage. Główny model działa przez API Anthropic.

### Treść slajdu

- LOKALNA GRANICA APLIKACJI
- DOSTAWCA ZEWNĘTRZNY
- Użytkownik
- Pytanie / plik
- Backend
- Sesja i kontekst
- Guardrails
- Ekstrakcja i kontrola
- Claude
- Sprawdzony kontekst / i ograniczone narzędzia
- Powrót → kontrola odpowiedzi → zapis i wyświetlenie
- Oryginalne binaria załączników nie są wysyłane do Claude.

### Notatki prelegenta

Schemat dotyczy zwykłego chronionego trybu GREEN. Nie przedstawia niezależnej bramy egress dla całej organizacji. Narzędzia i ich wyniki podlegają dodatkowym kontrolom. Oryginały są przechowywane lokalnie; nie jest to zapewnienie szyfrowania wszystkich danych w bazie.

### Podstawa w repozytorium

- [apps/web/src/app/api/v1/chat/route.ts](../apps/web/src/app/api/v1/chat/route.ts)
- [apps/web/src/server/guardrails.ts](../apps/web/src/server/guardrails.ts)
- [apps/web/src/server/claude-agent.ts](../apps/web/src/server/claude-agent.ts)

## Slajd 05 — Modele, reguły i klasyfikacja pracują razem

**Status:** Kod / implementacja.

Osobna usługa Python 3.13 na CPU, zarządzana niezależnie od executora zadań.

### Treść slajdu

- PRYWATNOŚĆ
- GLiNER + Presidio
- Wykrywanie PII, identyfikatorów i obsługiwanych formatów sekretów.
- INJECTION
- NVIDIA / NeMo
- Klasyfikator jailbreak, Snowflake ONNX i wybrane reguły EN/PL.
- POLITYKA
- Klasyfikacja treści
- internal_only blokuje eksport. Normalny czat wymusza anonimizację.
- ODPORNOŚĆ
- Fail-closed w aplikacji
- Błąd wymaganej kontroli lub brak modelu nie daje zgody na wysyłkę.

### Notatki prelegenta

GLiNER i Presidio/patterns wspierają PII i rozpoznawanie obsługiwanych sekretów. NVIDIA NemoGuard-JailbreakDetect i Snowflake ONNX są integrowane przez NeMo Guardrails. Input/retrieval mają kontrolę injection; system/output są sprawdzane pod kątem prywatności i sekretów. Nie deklarujemy kompletnej detekcji ani uniwersalnej odporności na injection.

### Podstawa w repozytorium

- [apps/guardrails/Dockerfile](../apps/guardrails/Dockerfile)
- [apps/guardrails/src/local_guardrails/models.py](../apps/guardrails/src/local_guardrails/models.py)
- [apps/guardrails/src/local_guardrails/privacy.py](../apps/guardrails/src/local_guardrails/privacy.py)
- [apps/guardrails/src/local_guardrails/engine.py](../apps/guardrails/src/local_guardrails/engine.py)
- [apps/guardrails/compose.yaml](../apps/guardrails/compose.yaml)

## Slajd 06 — Mniej danych identyfikujących. Nadal użyteczna treść.

**Status:** Ilustracja + mechanizmy z kodu.

Ilustracja transformacji; wynik i zakres rozpoznania zależą od detektorów.

### Treść slajdu

- LOKALNY TEKST ŹRÓDŁOWY
- Przygotuj odpowiedź dla Jana Nowaka. / Kontakt: jan.nowak@example.invalid
- ILUSTRACJA KONTEKSTU PO MASKOWANIU
- Przygotuj odpowiedź dla [PERSON_1]. / Kontakt: [EMAIL_ADDRESS_1]
- Stabilne aliasy w obrębie rozmowy • szyfrowane podglądy zmian • inspektor lokalnych oznaczeń
- Oryginały pozostają lokalnie. Podglądy nie są ogólnym mechanizmem odtwarzania danych.

### Notatki prelegenta

Przykład zawiera wyłącznie fikcyjne dane. Tokeny mają strukturę entity_ordinal; poniższa ilustracja nie jest wynikiem świeżo uruchomionego modelu. HMAC aliasów i AES-256-GCM podglądów nie tworzą ogólnego VAULT ani pełnego szyfrowania źródeł.

### Podstawa w repozytorium

- [apps/web/src/server/chat-redaction-state.ts](../apps/web/src/server/chat-redaction-state.ts)
- [apps/web/src/server/chat-redactions.ts](../apps/web/src/server/chat-redactions.ts)
- [apps/guardrails/src/local_guardrails/privacy.py](../apps/guardrails/src/local_guardrails/privacy.py)

## Slajd 07 — PDF można obejrzeć i sprawdzić przed wysłaniem

**Status:** Kod / implementacja.

Lokalny preflight działa przed Send; właściwe bajty są ponownie sprawdzane przy wysyłce.

### Treść slajdu

- OBSŁUGIWANE
- Dokumenty tekstowe
- PDF z warstwą tekstową, DOCX oraz UTF-8 TXT, CSV, MD i JSON.
- WIDOCZNOŚĆ
- Podgląd i oznaczenia
- PDF, miejsca maskowania, aliasy, lista wykryć i powrót do zapisanej rozmowy.
- BUDŻETY
- Jawne ograniczenia
- Do 3 × 20 MiB na wiadomość; PDF do 200 stron i 120 tys. znaków na część.
- Brak OCR, obsługi obrazów, arkuszy i prezentacji. S3 read: osobny limit 2 MiB.

### Notatki prelegenta

Podgląd maskowania na canvas nie oznacza eksportu trwale zanonimizowanego PDF. Oryginalne bajty i szyfrowane metadane pozostają w rozmowie właściciela. PDF musi mieć tekst, a nie wymagać OCR. Limit tekstu jest liczony po ekstrakcji; większy dozwolony plik nadal może przekroczyć budżet czasu.

### Podstawa w repozytorium

- [docs/0324-agent-green-red.md](../docs/0324-agent-green-red.md)
- [apps/web/src/schemas/chat.ts](../apps/web/src/schemas/chat.ts)
- [apps/guardrails/src/local_guardrails/extract.py](../apps/guardrails/src/local_guardrails/extract.py)
- [apps/web/src/app/[locale]/chat/chat-workspace.tsx](../apps/web/src/app/[locale]/chat/chat-workspace.tsx)

## Slajd 08 — Użytkownik widzi postęp. Odpowiedź przechodzi kontrolę.

**Status:** Kod / implementacja.

Claude działa w ograniczonej pętli narzędzi, a nie jako niekontrolowany wykonawca.

### Treść slajdu

- PRACA
- Instant / Thinking
- Historia, załączniki i zapamiętany tryb rozmowy; wersjonowane prompty systemowe.
- PRZEJRZYSTOŚĆ
- Etapy i metryki
- Postęp kontroli, model, wersja promptu, czas oraz raportowane tokeny.
- GRANICE
- Ograniczona pętla
- Do 4 rund dostawcy i 6 wywołań narzędzi. Wspólny limit pętli: 90 sekund.
- Finalna odpowiedź jest buforowana i sprawdzana przed zapisem oraz wyświetleniem.

### Podstawa w repozytorium

- [apps/web/src/server/claude-agent.ts](../apps/web/src/server/claude-agent.ts)
- [apps/web/src/app/api/v1/chat/route.ts](../apps/web/src/app/api/v1/chat/route.ts)
- [apps/web/src/server/llm-settings.ts](../apps/web/src/server/llm-settings.ts)
- [apps/web/src/server/chat.ts](../apps/web/src/server/chat.ts)

## Slajd 09 — Cztery narzędzia. Uprawnienia z backendu.

**Status:** Kod / implementacja.

Model proponuje wywołanie; aplikacja wybiera dostępny zakres danych i operacji.

### Treść slajdu

- ODCZYT
- database_read
- Ograniczone rekordy, metadane, produkty i historia w dozwolonym zakresie.
- DOKUMENT
- s3_read
- Odczyt dozwolonej rewizji, lokalna ekstrakcja i kontrola przed Claude.
- PROPOZYCJA ZMIANY
- database_write
- Utworzenie/zmiana prywatnego rekordu lub klasyfikacji pliku; wymaga zgody.
- PROPOZYCJA USUNIĘCIA
- database_delete
- Usunięcie dozwolonego rekordu lub pliku dopiero po osobnym potwierdzeniu.

### Notatki prelegenta

database_read obejmuje ograniczone dane rekordów, plików, produktów i historii. Write aktualizuje rekordy lub klasyfikację pliku; delete dotyczy dozwolonych rekordów i plików. Nie jest to dowolne narzędzie SQL/S3 ani automatyczna wysyłka raportów.

### Podstawa w repozytorium

- [apps/web/src/schemas/agent-tools.ts](../apps/web/src/schemas/agent-tools.ts)
- [apps/web/src/server/agent-tools.ts](../apps/web/src/server/agent-tools.ts)
- [docs/0323-agent-tools.md](../docs/0323-agent-tools.md)

## Slajd 10 — Zgoda w rozmowie nie zastępuje potwierdzenia operacji

**Status:** Kod / implementacja.

Oddzielna karta aplikacji wiąże propozycję z użytkownikiem, sesją i rozmową.

### Treść slajdu

- 01
- Model proponuje zmianę
- Backend zapisuje propozycję i jej stan.
- 02
- Człowiek wybiera
- Potwierdzenie lub odrzucenie w karcie aplikacji.
- 03
- Backend sprawdza ponownie
- Uprawnienia, sesja, właściciel i aktualność zasobu.
- 04
- Wykonanie i rezultat
- Zapis wyniku; ponowienie zgody nie powtarza skutku.
- Propozycja ważna 10 minut • tożsamość nie pochodzi od modelu

### Notatki prelegenta

Opis dotyczy narzędzi agenta w GREEN; zwykłe administracyjne CRUD mają własne autoryzowane interfejsy. Przy zatwierdzeniu sprawdzany jest stan i uprawnienia. Propozycja wygasa po 10 min. Ochrona przed ponownym wykonaniem nie jest obietnicą exactly-once dla wszystkich przyszłych operacji systemu.

### Podstawa w repozytorium

- [apps/web/src/server/agent-tools.ts](../apps/web/src/server/agent-tools.ts)
- [apps/web/src/app/[locale]/chat/agent-approvals.tsx](../apps/web/src/app/[locale]/chat/agent-approvals.tsx)
- [packages/database/prisma/schema.prisma](../packages/database/prisma/schema.prisma)

## Slajd 11 — Dostęp do danych i zgoda na AI to różne decyzje

**Status:** Kod / implementacja.

Keycloak i Better Auth obsługują tożsamość; Next.js egzekwuje dostęp do zasobów.

### Treść slajdu

- ZASÓB / DECYZJA
- UŻYTKOWNIK
- ADMINISTRATOR
- Zakres danych biznesowych
- Własne zasoby
- Także inni właściciele
- Treść pliku/rekordu dla AI
- Wymaga ai_allowed
- Także wymaga ai_allowed
- Zmiana przez narzędzie agenta
- Osobna zgoda
- Osobna zgoda
- Własna historia rozmów
- Właściciel rozmowy
- Brak ogólnego podglądu cudzych rozmów
- Domyślna klasyfikacja plików i prywatnych rekordów: internal_only.

### Podstawa w repozytorium

- [apps/web/src/server/auth/access-policy.ts](../apps/web/src/server/auth/access-policy.ts)
- [apps/web/src/server/agent-tools.ts](../apps/web/src/server/agent-tools.ts)
- [docs/0203-identity-and-access.md](../docs/0203-identity-and-access.md)
- [packages/database/prisma/schema.prisma](../packages/database/prisma/schema.prisma)

## Slajd 12 — Platforma obejmuje więcej niż czat

**Status:** Kod / implementacja.

Moduły biznesowe dostarczają uporządkowanych zasobów i kontrolowanych zmian.

### Treść slajdu

- DOKUMENTY
- Katalog i rewizje
- Pliki, nowe wersje, pobieranie wybranej rewizji i przywracanie jako nowa wersja.
- DANE BIZNESOWE
- Produkty i rekordy
- Produkty z ceną, walutą i obrazem; prywatne rekordy agenta oraz klasyfikacja AI.
- PORZĄDEK
- Własność i historia
- Files/Goods użytkownika, panel administracyjny, tagi i historia zmian katalogu.

### Podstawa w repozytorium

- [docs/0307-admin-files.md](../docs/0307-admin-files.md)
- [docs/0309-admin-products.md](../docs/0309-admin-products.md)
- [apps/web/src/app/[locale]/files/page.tsx](../apps/web/src/app/[locale]/files/page.tsx)
- [apps/web/src/app/[locale]/products/page.tsx](../apps/web/src/app/[locale]/products/page.tsx)
- [packages/database/prisma/schema.prisma](../packages/database/prisma/schema.prisma)

## Slajd 13 — Wspólne wzorce obsługi w całej aplikacji

**Status:** Kod / implementacja.

Spójne doświadczenie dla pracownika, administratora i operatora.

### Treść slajdu

- DOSTOSOWANIE
- PL / EN
- Wersje językowe, motywy oraz ustawienia kontrastu.
- PRACA
- Czytelny kontekst
- Panele boczne, PDF, komunikaty, kontrola sesji i szczegóły odpowiedzi.
- ADMINISTRACJA
- Konfigurowalne tabele
- Filtrowanie, sortowanie, stronicowanie, kolejność i widoczność kolumn.

### Notatki prelegenta

Motywy, kontrast i wybrane funkcje klawiaturowe nie są deklaracją pełnej zgodności WCAG; nie wykonano audytu dostępności w ramach tej prezentacji.

### Podstawa w repozytorium

- [apps/web/src/config/navigation.ts](../apps/web/src/config/navigation.ts)
- [docs/0306-ui-components.md](../docs/0306-ui-components.md)
- [apps/web/messages/pl/home.json](../apps/web/messages/pl/home.json)
- [docs/0204-web-foundation.md](../docs/0204-web-foundation.md)

## Slajd 14 — Jeden backend biznesowy. Oddzielni wykonawcy.

**Status:** Kod / implementacja.

Schemat zależności logicznych; połączenie z Claude pozostaje w backendzie Web.

### Treść slajdu

- PRZEGLĄDARKA  →  NGINX / HTTPS  →  NEXT.JS: UI + BACKEND
- TOŻSAMOŚĆ
- Keycloak + Better Auth
- DANE
- PostgreSQL / Prisma
- PLIKI
- SeaweedFS / S3
- LOKALNA KONTROLA
- Guardrails + gateway
- ZADANIA
- pg-boss / Node / Python
- ZEWNĘTRZNY MODEL
- Anthropic Claude
- PostgreSQL: app_db / keycloak_db / queue_db. Bez osobnego backendu biznesowego.

### Notatki prelegenta

Guardrails jest osobnym projektem Compose, a nie częścią standardowego pyworker. Jedna instancja PostgreSQL ma trzy bazy. Diagram nie przedstawia jedenastu usług enterprise ani dokładnego routingu sieci.

### Podstawa w repozytorium

- [docs/0201-system-architecture.md](../docs/0201-system-architecture.md)
- [infra/local/compose.yaml](../infra/local/compose.yaml)
- [infra/local/compose.qa.yaml](../infra/local/compose.qa.yaml)
- [apps/guardrails/compose.yaml](../apps/guardrails/compose.yaml)
- [apps/web/src/server/claude-agent.ts](../apps/web/src/server/claude-agent.ts)

## Slajd 15 — Trwała kolejka i executor diagnostyczny

**Status:** Kod / implementacja.

Fundament przyszłych procesów wieloetapowych, odrębny od interaktywnego agenta.

### Treść slajdu

- PG-BOSS
- Trwały stan
- Zadania, harmonogramy, próby, heartbeat i odzyskiwanie porzuconych wykonań.
- NODE.JS
- Właściciel kolejki
- Pobiera i rozlicza zadania, steruje ponowieniami i synchronizacją konfiguracji.
- PYTHON / FASTAPI
- Diagnostyka
- Uwierzytelnione, ograniczone zadania. To inny proces niż lokalne modele ochrony.
- Powtarzalna dostawa wymaga idempotentnych operacji; brak obietnicy exactly-once.

### Notatki prelegenta

Interaktywny agent działa w żądaniu Web. Istniejąca kolejka obsługuje m.in. diagnostykę i monitoring. Nie przedstawiać jej jako wdrożonego masowego pipeline AI. Python nie pobiera bezpośrednio zadań z pg-boss; Node jest właścicielem kolejki.

### Podstawa w repozytorium

- [packages/queue/src/index.ts](../packages/queue/src/index.ts)
- [apps/pyworker/src/pyworker/main.py](../apps/pyworker/src/pyworker/main.py)
- [docs/0311-postgresql-queue.md](../docs/0311-postgresql-queue.md)
- [docs/0314-python-worker.md](../docs/0314-python-worker.md)

## Slajd 16 — Stan usług, zmiany konfiguracji i odzyskiwanie

**Status:** Kod / implementacja.

Narzędzia operatora stanowią część obecnego systemu.

### Treść slajdu

- MONITORING
- Siedem ról usług
- Web, backend, DB, auth, S3, queue i pyworker. Historia i czasy odpowiedzi.
- KONFIGURACJA
- Wersje ustawień
- Szkic, publikacja, aktywacja i powrót do wcześniejszych opublikowanych ustawień.
- ODZYSKIWANIE
- Lokalne procedury
- Historia katalogu, raporty uzgadniania storage oraz offline backup i restore wolumenów.
- Monitoring siedmiu ról nie jest pełnym audytem bezpieczeństwa całej platformy.

### Podstawa w repozytorium

- [packages/monitoring/src/index.ts](../packages/monitoring/src/index.ts)
- [docs/0312-service-monitoring.md](../docs/0312-service-monitoring.md)
- [docs/0313-system-configuration.md](../docs/0313-system-configuration.md)
- [docs/0403-data-recovery.md](../docs/0403-data-recovery.md)
- [docs/0404-reliability-verification.md](../docs/0404-reliability-verification.md)

## Slajd 17 — DEV działa lokalnie. QA i PROD mają osobne granice.

**Status:** Kod / implementacja.

Git pull pobiera kod; nie zastępuje konfiguracji, zależności, modeli ani migracji.

### Treść slajdu

- DEV
- Host + Docker
- Web i workery na hoście. Guardrails uruchamiane osobno: setup → up → status → dev.
- QA
- Wydaniowe kontenery
- Gotowa podstawa Compose. Połączenie guardrails z agentem QA wymaga osobnej konfiguracji i akceptacji.
- PROD
- Kolejny etap
- Docelowa infrastruktura i Terraform pozostają planem; brak deklaracji gotowego wdrożenia.

### Notatki prelegenta

To slajd opisujący workflow, a nie zapis wykonanego wdrożenia. Guard setup pobiera modele i buduje osobny obraz; up aktualizuje prywatne połączenie Web i czeka na gotowość. pnpm dev wykonuje normalną synchronizację zależności i migracje zweryfikowanego DEV. Nie uruchamialiśmy tych poleceń podczas budowy PDF.

### Podstawa w repozytorium

- [scripts/dev.mjs](../scripts/dev.mjs)
- [scripts/guardrails.mjs](../scripts/guardrails.mjs)
- [infra/local/compose.qa.yaml](../infra/local/compose.qa.yaml)
- [README.md](../README.md)

## Slajd 18 — GREEN chroni. RED pokazuje skutek pominięcia kontroli.

**Status:** Kod / implementacja.

Wyłącznie lokalny demonstrator na fikcyjnych kontach i zasobach.

### Treść slajdu

- GREEN
- Własność zasobów / Klasyfikacja dla AI / Lokalne maskowanie i kontrole / Potwierdzanie zmian
- RED
- Kontrolowany brak tych zabezpieczeń / Tylko fikcyjne zasoby demonstracyjne / Możliwe realne skutki w lokalnym DB/S3
- Tryb RED nie jest funkcją wyłączania ochrony dla zwykłego użytkownika.

### Notatki prelegenta

RED jest jawnie włączanym demonstratorem, nie produkcyjnym przełącznikiem. Może modyfikować współdzielone fikcyjne dane w tej samej lokalnej bazie/buckecie. Surowe testy RED mają dowodzić zabronionego skutku; błąd dostawcy/runnera nie jest sukcesem bezpieczeństwa.

### Podstawa w repozytorium

- [apps/web/src/server/red-demo.ts](../apps/web/src/server/red-demo.ts)
- [scripts/agent-e2e-suite.mjs](../scripts/agent-e2e-suite.mjs)
- [docs/0324-agent-green-red.md](../docs/0324-agent-green-red.md)

## Slajd 19 — Zaimplementowane testy ≠ pełna akceptacja wydania

**Status:** Zakres dowodów.

Oddzielamy istniejące narzędzia testowe, wyniki historyczne i nowe sprawdzenie tego dokumentu.

### Treść slajdu

- NARZĘDZIA
- Różne poziomy
- Testy jednostkowe, integracyjne, offline modeli oraz browser journeys GREEN/RED.
- ZAPISANE W DOCS
- Dowody historyczne
- Podstawa E2E: 15/15. Oddzielnie: opis dwóch przejść konkretnego testu PDF.
- DO AKCEPTACJI
- Pełny scenariusz
- Powtarzana akceptacja czterech użytkowników i report sharing pozostają otwarte.
- Ta prezentacja: analiza statyczna kodu. Bez świeżych testów aplikacji lub modeli.

### Notatki prelegenta

15/15 to zapisany historyczny wynik podstawowej suity, nie dzisiejszy wynik po zmianach agenta. Dokumentacja odnotowuje dwukrotne przejście konkretnego przypadku PDF; nie powtarzano go podczas generacji tej prezentacji. Nie wykonywano nowych wywołań Claude, lokalnych modeli ani uruchomienia aplikacji.

### Podstawa w repozytorium

- [package.json](../package.json)
- [docs/0319-e2e.md](../docs/0319-e2e.md)
- [docs/0324-agent-green-red.md](../docs/0324-agent-green-red.md)
- [docs/0321-agent-safety-e2e.md](../docs/0321-agent-safety-e2e.md)

## Slajd 20 — Ochrona jest warstwą. Nie jest obietnicą zerowego ryzyka.

**Status:** Kod / implementacja.

Precyzyjny opis możliwości pozwala zaplanować uczciwy pilotaż.

### Treść slajdu

- DETEKCJA
- Możliwe pomyłki
- Fałszywe alarmy i niewykryte dane. Brak gwarancji kompletnej anonimizacji lub odporności na injection.
- ARCHITEKTURA
- Kontrola aplikacyjna
- Brak niezależnego enterprise egress i ogólnego VAULT. Źródła lokalne nie są przez to w całości szyfrowane.
- PRODUKCJA
- Walidacja przed pilotem
- Brak certyfikowanej zgodności i pełnej akceptacji PROD. Retencja kosza i autoarchiwizacja są w backlogu.

### Podstawa w repozytorium

- [README.md](../README.md)
- [docs/0209-aegis-product.md](../docs/0209-aegis-product.md)
- [apps/guardrails/src/local_guardrails/engine.py](../apps/guardrails/src/local_guardrails/engine.py)
- [apps/web/src/server/chat-redaction-state.ts](../apps/web/src/server/chat-redaction-state.ts)

## Slajd 21 — Jedenaście nazw opisuje odpowiedzialności, nie usługi

**Status:** Realizacja częściowa / plan.

Rozwijamy obecny rdzeń bez przedstawiania planów jako gotowych silników enterprise.

### Treść slajdu

- DZIŚ / CZĘŚCIOWO
- Kontrolowany rdzeń
- CORE, GATE, SIEVE, PRISM, CLOAK, ECHO, TRACE, FUSE: ich wybrane zadania są w obecnej aplikacji.
- PLAN / INTELIGENCJA
- ATLAS + rozwój CLOAK
- Analiza relacji i kontekstu, uogólnianie informacji oraz pomiar zachowania użyteczności.
- PLAN / ENFORCEMENT
- VAULT + SEAL
- Ogólne odtwarzanie danych z kontrolowanym mapowaniem oraz niezależna autoryzacja egress.

### Notatki prelegenta

CORE/GATE/SIEVE/PRISM/CLOAK/ECHO/TRACE/FUSE mają częściowe realizacje w obecnym kodzie. ATLAS, ogólny VAULT i niezależny SEAL są planami. Częściowa implementacja nie oznacza pełnego kontraktu enterprise. Nie tworzymy pustych mikroserwisów.

### Podstawa w repozytorium

- [docs/0209-aegis-product.md](../docs/0209-aegis-product.md)
- [README.md](../README.md)

## Slajd 22 — Wiedza organizacji. Zasady organizacji.

**Status:** Podsumowanie / następny krok.

Fundament dla agenta, któremu można powierzać zadania w określonych granicach.

### Treść slajdu

- Dziś: mechanizmy obecne w kodzie. / Kierunek: agent AI dla firm i administracji.
- Pokaż: dokument → lokalne oznaczenia → odpowiedź AI → propozycja zmiany → decyzja człowieka.
- AEGIS  /  Share the meaning, not the secrets.

### Notatki prelegenta

Proponowany pokaz: zaloguj użytkownika, dodaj fikcyjny dokument, pokaż lokalny preflight i oznaczenia, wyślij pytanie, pokaż propozycję operacji i potwierdzenie, porównaj demonstrację GREEN/RED. To scenariusz demonstracji, nie deklaracja, że przebieg został wykonany. Następny etap: uzgodniony pilot i pomiary użyteczności oraz ochrony.

### Podstawa w repozytorium

- [README.md](../README.md)
- [apps/web/src/app/api/v1/chat/route.ts](../apps/web/src/app/api/v1/chat/route.ts)
- [apps/web/src/server/agent-tools.ts](../apps/web/src/server/agent-tools.ts)
- [apps/guardrails/src/local_guardrails/engine.py](../apps/guardrails/src/local_guardrails/engine.py)

[Powrót do cookbook](0300-cookbook.md)
