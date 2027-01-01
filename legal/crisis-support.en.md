# About Crisis Support

When the iOS version of SullyOS (糯米机) recognizes a statement about self-harm or suicide in a chat, it displays mental health hotlines and the emergency number. This page explains how the feature works and where it falls short.

SullyOS is not a medical or mental health service. Characters are played by an AI model and cannot replace professional help. If you or someone near you is in danger, call your local emergency number directly.

## What the feature does

- When text you send from the private chat or group chat input box contains a clear intent to harm yourself or end your life, a card listing the hotlines and emergency number for the current region appears at the top of the chat.
- When the text expresses despair without a clear intent, devices whose storefront region is the United States show the same card. In other regions only a one-line notice appears, at most once each time the app is opened, and tapping it opens the same card. The United States is treated differently because laws in some states apply when a user expresses suicidal thoughts, whether or not the intent is clear.
- Your message is sent as usual. The card is not added to the chat history and is not sent to the AI model.
- The hotlines can be viewed at any time under "设置 → 心理援助" (Settings → Mental Health Support).

## How it decides

- The check runs entirely on your device using fixed keyword rules. It does not use an AI model.
- The app does not tell anyone what triggered the notice, and it does not contact any person or organization on your behalf.
- It currently recognizes Chinese (Simplified and Traditional) and English.

## Limitations

- The check relies on keywords and sentence patterns, so it both misses statements and raises false alarms. Indirect or veiled wording, homophones and abbreviations may not be recognized, and some jokes and exaggerations are taken literally.
- Languages other than Chinese and English are not recognized.
- For a very long single sentence, only the beginning and the end are checked.
- Voice messages sent as recordings, images, stickers, calls and other scenes such as "见面" (Date) are not checked.
- Whether the card appears is not an assessment of your condition.

## Region and closing the card

- Hotlines are chosen by the device's App Store storefront region, or by the system region if that is unavailable. You can choose a different region on the card or in Settings. The closing rules below follow the storefront region (or the system region if that is unavailable) and are not affected by this choice.
- If the storefront region is the United States, the interval before the card can appear again grows with the number of times it has been closed, up to 2 hours. It starts over once 7 days have passed since the card was last closed. For this purpose the app stores on your device the number of times the card was closed and the time from which it may appear again.
- In other regions, once the card is closed it does not appear again until the app is reopened.

## Counting

If the storefront region is the United States and the app was downloaded from the App Store as a public release, the number of times the card appears is reported so that a yearly figure can be published. The report only says that the card appeared once. It contains no message content, character, conversation or trigger reason, and it is not linked to other analytics records.

This item is not controlled by the "使用统计" (Usage Analytics) switch in Settings, because laws in some US states require operators to count and publish this number. All other analytics remain controlled by that switch. Other regions and TestFlight builds do not report it.

## Hotlines by region

- **Mainland China** (emergency 120)
  - National mental health hotline (全国统一心理援助热线): call 12356, at least 18 hours a day, hours vary by location
- **Hong Kong (China)** (emergency 999)
  - Mental Health Support Hotline (情緒通): call 18111, 24 hours
  - The Samaritans Hong Kong (香港撒瑪利亞會): call 2896 0000, 24 hours, https://samaritans.org.hk/
- **Macao (China)** (emergency 999)
  - Caritas life hotline (明愛生命熱線): call 2852 5222, 24 hours, https://www.caritas.org.mo/youth-and-community-service/213
  - Expat Life Hope (English and Portuguese): call 2852 5777, Sunday to Tuesday 14:00–22:00, Thursday to Saturday 10:00–18:00, https://www.caritas.org.mo/youth-and-community-service/213
- **Taiwan (China)** (emergency 119)
  - Suicide prevention hotline (安心專線): call 1925, 24 hours
- **Japan** (emergency 119)
  - Yorisoi Hotline (よりそいホットライン): call 0120-279-338, 24 hours, https://www.since2011.net/yorisoi/
  - #Inochi SOS (#いのちSOS): call 0120-061-338, 09:00–22:30, https://www.lifelink.or.jp/inochisos/
- **South Korea** (emergency 119)
  - Suicide prevention hotline (자살예방상담전화): call or text 109, 24 hours, https://www.129.go.kr/109
- **Singapore** (emergency 995)
  - Samaritans of Singapore (SOS): call 1767, 24 hours, https://www.sos.org.sg/our-services/
- **Malaysia** (emergency 999)
  - Befrienders KL: call 03-7627 2929, 24 hours, https://befrienders.org.my/get-help/i-need-help-right-now/
  - Talian HEAL: call 15555, 08:00–24:00
- **United States** (emergency 911)
  - 988 Suicide & Crisis Lifeline: call or text 988, 24 hours, https://988lifeline.org/get-help/
- **Canada** (emergency 9-1-1)
  - 9-8-8: Suicide Crisis Helpline: call or text 9-8-8, 24 hours, https://988.ca/
- **United Kingdom** (emergency 999)
  - Samaritans: call 116 123, 24 hours, https://www.samaritans.org/how-we-can-help/contact-samaritan/
  - Shout: text 85258, 24 hours, https://giveusashout.org/get-help/
- **Australia** (emergency 000)
  - Lifeline: call 13 11 14 or text 0477 13 11 14, 24 hours, https://www.lifeline.org.au/get-help/
- **New Zealand** (emergency 111)
  - 1737, Need to talk?: call or text 1737, 24 hours, https://1737.org.nz/
- **Germany** (emergency 112)
  - TelefonSeelsorge: call 116 123, 24 hours, https://www.telefonseelsorge.de/
- **France** (emergency 15)
  - Numéro national de prévention du suicide: call 3114, 24 hours, https://3114.fr/

All hours are local time. Numbers verified on 2026-12-23. Numbers may change; please refer to official local information.

No hotlines are listed yet for other regions. There the card asks you to contact the local emergency number or a mental health hotline and links to an international directory of helplines.

## Contact

If a hotline number is wrong, or if you have comments about this feature, write to legal@yukine.cc.
