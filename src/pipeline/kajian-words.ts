// The vocabulary of kajian, in lower case and in the spellings that the models use. Words that keep turning up in the
// wrong script belong here.

const list = (words: string) => new Set(words.trim().split(/\s+/));

/** Arabic words as the Indonesian model spells them that are also common Indonesian, English or web words. */
export const ARABIC_FUNCTION_WORDS = list(`
  man fi fil wa wal wat wala walam walan la min minal ila ilal inna innal innama innallaha anna annal annahu an ani
  bi bil li lil ma maa hum huwa hiya au aw qala qalat qalu qul yaqul yaqulu kana kanat kanu yakun yakunu lam lan qad
  laqad fa illa ala alal alaika alaikum lahu laha lahum lana lakum laka bihi biha bihim fihi fiha fihim minhu minha
  minhum anhum anil kullu kulla kulli kullun hatta idza idha iza baina inda indal ma'a allazi alladzi alladzina
  allazina allati allatii hadza haza hadzihi dzalika zalika tilka ulaika ayyuha ayyuhal ayyuhalladzina amanu amana
  kafaru lillah lillahi billah billahi wallahu wallahi fahuwa fainna fainnahu wainna sami'tu akhbarana haddatsana nas
  naas yazid hudan hudal alihi aalihi lisani qalbi sadri amri allahumma allahummaghfir allahummaj'al anta iz idz mim
  bal minas minan fis fin fir faman liman kalla kun arda ardi ardhi awa wan lak lau ilaha alla amma kutiba bima alan
  abdun abdu rabbi rabbana rabbuna rabbukum nafs nafsi yauma yaumal yaumul yaumil kafirun kafirin al ar as ad at az
  adz ats asy
`);

/**
 * Religious vocabulary that Indonesian has borrowed from Arabic: no sign of Arabic speech, and hardly one against it.
 * Religious words from elsewhere ("dosa", "puasa") don't belong here: nobody says them in Arabic.
 */
export const KAJIAN_WORDS = list(`
  allah allahu rasulullah rasul salam nabi nabiyullah sahabat tabiin salaf salafus ulama ustaz ustadz ustadzah ustazah
  syaikh syekh habib imam insyaallah insya masyaallah masya subhanallah alhamdulillah alhamdulillahi bismillah
  bismillahirrahmanirrahim astaghfirullah astagfirullah allahuakbar assalamualaikum assalamu'alaikum waalaikumsalam
  wa'alaikumussalam warahmatullahi warahmatullah wabarakatuh wabarakatuhu amin aamiin rabbal alamin 'alamin alaamin
  sallallahu shallallahu sholallahu salallahu alaihi 'alaihi wasallam wassalam sallam subhanahu ta'ala taala azza
  wajalla jalla radhiallahu radiallahu radhiyallahu rodhiallahu anhu 'anhu anha 'anha anhuma anhum rahimahullah
  rahimahumullah rahmatullah hafizhahullah alaihissalam alaihisalam alaihimussalam barakallahu barakallah jazakallah
  jazakumullah khairan katsiran fiikum fikum wallahualam bissawab bishawab audzubillah lillahitaala fisabilillah saw
  swt ra salat shalat sholat solat salawat shalawat selawat wudu wudhu tayamum azan adzan iqamah iqamat zikir dzikir
  doa saum shaum zakat sedekah infak infaq wakaf haji umrah umroh kurban qurban akikah aqiqah hadis hadits
  hadist sunah sunnah sunat bidah bid'ah fikih fiqih fiqh akidah aqidah tauhid syirik kufur kafir munafik mukmin
  muslim muslimah muslimin muslimat mukminin mukminat iman islam ihsan ikhlas takwa taqwa tawakal sabar syukur
  istiqamah istikamah istighfar taubat tobat maksiat jariah jariyah halal haram makruh mubah wajib fardu
  fardhu rukun syarat tartib thaharah najis junub mahram muhrim aurat hijab jilbab khimar nikah talak khulu iddah
  nafkah riba gharar syariah syariat dakwah kajian majelis taklim tausiah tausiyah khotbah khutbah khatib jamaah
  jemaah makmum musala mushola musholla masjid masjidil ka'bah kabah makkah mekah mekkah madinah zuhud zuhdi warak
  wara' qanaah tawadhu tawaduk riya ujub takabur hasad ghibah gibah fitnah namimah jihad mujahid syahid syuhada
  akhirat kiamat barzakh kubur jannah jahanam firdaus malaikat jibril mikail israfil izrail iblis setan
  syaitan syetan jin dajjal yakjuj makjuj nuh ibrahim musa isa muhammad ahmad adam hawa yusuf ramadan ramadhan syawal
  zulhijah dzulhijjah muharam muharram rajab syaban sya'ban rabiulawal lailatul qadar tarawih witir tahajud duha
  dhuha subuh zuhur dzuhur asar ashar magrib maghrib isya ayat surah surat juz tafsir tajwid mushaf alquran quran
  al-qur'an al-quran sunan sahih shahih hasan dhaif daif maudhu sanad matan rawi perawi riwayat mutawatir kitab bab
  fatwa ijmak ijma qiyas mazhab madzhab hanafi maliki syafii syafi'i hambali hanbali bukhari tirmidzi tirmizi nasai
  majah dawud daud malik hikmah berkah barakah rahmat rahmah hidayah taufik taufiq ridha rida rido qada takdir ajal
  rezeki rizki nikmat musibah amal amalan ibadah ibadat umat ummat ukhuwah silaturahmi silaturahim uzur
  udzur niat hajat mudarat mudharat maslahat manfaat mafhum maksum makna istilah lafaz lafadz fadhilah fadilah fadail
  fadhail adab akhlak akhlaq zalim dzalim adil insaf hayat wafat jenazah jahiliah jahiliyah jahiliyyah balig
  baligh mahsyar targhib tarhib rafas rafats nahwu sharaf sarif bahawasanya naudzubillah na'udzubillah nauzubillah
  waliyullah tilawah murojaah murajaah hafiz hafidz hafizh ihram tawaf sa'i wukuf jumrah tarwiah tarwiyah tasyrik
  tasyriq tasrik nahar mabit miqat muhasabah iktikaf itikaf i'tikaf syubhat sakaratul sakratul almarhum almarhumah
  segumpal serapah solek ana antum huda qasim wuduk habil kabil qabil ummi umi abi hadirin hadirat takziah takziyah
  jasad maut mungkar munkar makruf ma'ruf nahi fahsya raudhah raudah arasy wada wada' baitulmaqdis lauhulmahfuz
  sangkakala sirat zaqqum zuriat hujah hujjah mihrab manasik wirid fulan fulanah

  habaib masyayikh masyaikh asatidz asatidzah murabbi mubaligh muballigh da'i santriwan santriwati halaqah daurah
  liqo talaqqi syarah hasyiyah muhadharah mauizah mau'izah uswah qudwah fuqaha fukaha muhaddits muhadits muhaddis
  mufassir mujtahid salihin jumhur amri albab ikhwah ikhwan akhwat qadi qadhi kadi musannif mushannif halqah
  mukadimah mukaddimah muqadimah muqaddimah

  manhaj salafiyah ash'ari asyari asy'ariyah ash'ariyah asyariyah asyairah maturidi maturidiyah muktazilah mu'tazilah
  khawarij murjiah murji'ah jabariyah qadariyah rafidhah ahlussunnah ahlusunah ahlus ahlu khilafiyah ikhtilaf furu
  furu' usuluddin ushuluddin rububiyah uluhiyah asmaul istiwa takwil ta'wil tasybih tamtsil ta'thil ta'til takyif
  tafwidh thaghut taghut khurafat tawassul tawasul tabarruk tabaruk istighosah istighatsah syafa'at karomah karamah
  auliya sufiyah thariqah suluk zawiyah ratib hizib barzanji manaqib manakib haul ruqyah rukiah istighasah istigasah
  isti'anah istianah istiadzah istiazah ghuluw guluw gulu

  taklid taqlid istinbat istinbath istidlal illat rajih rojih marjuh tarjih khilaf fasal mafsadat mafsadah mashlahah
  maqashid rukhsah azimah qath'i zhanni mukallaf mukalaf mumayyiz tamyiz istinja istinjak hadas hadats hadat hadast
  taharah thohir thahir tahir thahur thohur tahur thuhur najasah mutanajis mutanajjis musta'mal mustakmal musyammas
  khamar khamr qullah qullatain siwak muamalah mu'amalah mu'amalat mukhaffafah mughallazhah mutawassitah nifas
  istihadhah madzi wadi muwalat takbiratul tasyahud tasyahhud tahiyat tahiyatul qunut kunut rukuk ruku iktidal i'tidal
  sahwi rawatib
  qabliyah ba'diyah tuma'ninah tumaninah masbuk masbuq munfarid qashar qasar qadha muazin muadzin istikharah istisqa
  imsak imsakiyah iftar ta'jil takjil fidyah kafarat mustahik muzaki muzakki gharim muallaf nisab nishab zihar nusyuz
  khitbah walimah walimatul ursy qabul faraid faraidh syirkah mudharabah murabahah musyarakah ijarah wadiah maisir
  maysir talqin tahnik istikmal iduladha idulfitri halalbihalal muakkad muakkadah makbul maqbul mustajab mardud

  asbabun nuzul makkiyah madaniyah nasikh mansukh muhkam mutasyabih basmalah hamdalah isti'adzah ta'awudz tartil
  makhraj makharijul tahsin tahfiz tahfizh murottal murattal idgham ikhfa izhar iqlab qalqalah ghunnah marfu marfu'
  mauquf mursal munqathi tsiqah takhrij muttafaq muttafaqun ihya ulumuddin riyadhus shalihin bulughul maram nailul
  authar arbain arba'in syamail musnad mustadrak muwaththa

  mahabbah khauf roja' muraqabah mujahadah tadabur tadabbur tafakkur tazkiyah tazkiyatun qalbu bakhil sum'ah nifak
  nifaq fasiq zindik musyrikin mukhlis siddiq husnuzan husnudzon suuzan suudzon salehah birrul walidain silaturrahim
  itsar iffah tasamuh

  muhajirin anshar ansar khulafaur rasyidin quraish yatsrib khazraj habasyah hudaibiyah khandaq tabuk thaif buraq
  sidratul muntaha mikraj shirat haudh ya'juj ma'juj raqib atid nakir ya'qub ayyub syuaib syu'aib ilyasa zakariya
  khidir khidhir qarun namrud

  ghazzali suyuthi suyuti asqalani haitami haramain juwaini subki taimiyah qayim utsaimin sa'di qurthubi thabari
  daraquthni hibban khuzaimah baghawi dzahabi jauzi jauziyah qudamah hambal hanbal bashri tsauri fudhail nasa'i
  rahawaih tsabit mu'adz muadz hudzaifah khaththab ubaidah waqqash dzar hafshah hafsah shafiyyah juwairiyah maimunah
  mush'ab umair rabah yasir sumayyah
`);

/** The same for English, as far as it is spelled differently there or means something else in Indonesian ("dua": two). */
export const KAJIAN_WORDS_IN_ENGLISH = list(`
  hadith hadiths inshallah insha'allah mashallah masha'allah jannah jahannam baraka barakah salah dua duas du'a deen
  eeman tawheed tawhid shirk shariah sharia eid ummah ayah akhirah dunya sahaba sahabah seerah sirah tafseer sadaqah
  hijrah kaaba ka'aba sheikh shaykh shaikh ustadh alayhi wa
`);

/** Names of surahs that Indonesian speakers mention with the Arabic article: "surah Al-Jumu'ah". */
export const SURAHS = list(`
  fatihah baqarah nisa nisa' maidah an'am anam a'raf araf anfal taubah ra'd rad hijr nahl isra isra' kahfi anbiya
  anbiya' hajj haj mu'minun mukminun nur furqan syu'ara syuara naml qasas qashash ankabut 'ankabut rum sajdah ahzab
  saffat shaffat zumar syura zukhruf dukhan jasiyah jatsiyah ahqaf fath hujurat zariyat dzariyat tur thur najm qamar
  rahman waqi'ah waqiah hadid mujadilah mujadalah hasyr mumtahanah saff shaff jumu'ah jumuah jumah munafiqun tagabun
  taghabun talaq thalaq tahrim mulk qalam haqqah ma'arij maarij jinn jin muzzammil muzammil muddassir mudatsir
  muddatstsir qiyamah insan mursalat naba naba' nazi'at naziat takwir infitar infithar mutaffifin muthaffifin
  insyiqaq buruj tariq thariq a'la ala gasyiyah ghasyiyah ghasiyah fajr balad syams lail duha dhuha insyirah tin alaq
  'alaq qadr bayyinah zalzalah adiyat 'adiyat qari'ah qariah takasur takatsur asr ashr humazah fil ma'un maun kausar
  kautsar kafirun nasr nashr lahab ikhlas falaq nas naas
`);
