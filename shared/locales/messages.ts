/**
 * Messages du moteur Rust et du processus principal. Ils circulent et sont
 * enregistrés en français, forme de référence, puis sont traduits à l'affichage :
 * l'historique change donc de langue avec l'interface.
 *
 * `{0}` : valeur reprise telle quelle (nom, chemin, nombre) ;
 * `{#0}` : fragment lui-même traduisible. Le test `i18n.test.ts` compare cette
 * liste au code Rust et TypeScript.
 */
export const MESSAGES: Record<string, readonly [en: string, mg: string]> = {
  // Erreurs générales
  'Opération annulée.': ['Operation cancelled.', 'Nofoanana ny asa.'],
  'Une erreur interne est survenue.': ['An internal error occurred.', 'Nisy hadisoana anatiny.'],
  'Une erreur inattendue est survenue.': ['An unexpected error occurred.', 'Nisy hadisoana tsy nampoizina.'],
  'La demande est invalide.': ['The request is invalid.', 'Tsy mety ny fangatahana.'],
  'Demande refusée.': ['Request refused.', 'Nolavina ny fangatahana.'],
  'Opération interrompue par la fermeture de l\'application.': [
    'Operation interrupted because the application closed.',
    'Tapaka ny asa satria nikatona ny rindranasa.',
  ],
  'Cette opération ne peut pas être relancée.': ['This operation cannot be retried.', 'Tsy azo averina io asa io.'],
  'Saisissez à nouveau le mot de passe : il n’est jamais conservé.': [
    'Enter the password again: it is never stored.',
    'Ampidiro indray ny tenimiafina: tsy tehirizina mihitsy izy.',
  ],
  'Cet emplacement ne correspond à aucune opération connue.': ['This location does not match any known operation.', 'Tsy mifanaraka amin’ny asa fantatra io toerana io.'],
  'Cet élément a été déplacé ou supprimé.': ['This item has been moved or deleted.', 'Nafindra na voafafa io singa io.'],
  'Seul un dossier peut être ouvert.': ['Only a folder can be opened.', 'Lahatahiry ihany no azo sokafana.'],
  'Le système n’a pas pu ouvrir ce dossier.': ['The system could not open this folder.', 'Tsy afaka nanokatra io lahatahiry io ny rafitra.'],
  'Paramètres invalides.': ['Invalid settings.', 'Tsy mety ny fandrindrana.'],
  'Cette valeur de paramètre n’est pas acceptée.': ['This setting value is not accepted.', 'Tsy ekena io sandan’ny fandrindrana io.'],
  'Le stockage local ne répond pas.': ['Local storage is not responding.', 'Tsy mamaly ny fitehirizana eto an-toerana.'],
  'Le stockage local s’est arrêté.': ['Local storage has stopped.', 'Nijanona ny fitehirizana eto an-toerana.'],
  'Réponse invalide du stockage local.': ['Invalid response from local storage.', 'Tsy mety ny valin’ny fitehirizana eto an-toerana.'],
  'La base de données locale est inaccessible.': ['The local database is not accessible.', 'Tsy azo idirana ny angona eto an-toerana.'],
  'Entrée d\'historique incomplète.': ['Incomplete history entry.', 'Tsy feno ny firaketana ao amin’ny tantara.'],
  'Le moteur d’archivage est introuvable ou n’a pas pu démarrer.': [
    'The archiving engine was not found or could not start.',
    'Tsy hita na tsy afaka nanomboka ny motera fanaovana arisiva.',
  ],
  'Le moteur d’archivage n’a pas pu démarrer.': ['The archiving engine could not start.', 'Tsy afaka nanomboka ny motera fanaovana arisiva.'],
  'Le moteur d’archivage a envoyé une réponse invalide.': ['The archiving engine sent an invalid response.', 'Nandefa valiny tsy mety ny motera fanaovana arisiva.'],
  'Le moteur d’archivage s’est arrêté de façon inattendue.': ['The archiving engine stopped unexpectedly.', 'Nijanona tampoka ny motera fanaovana arisiva.'],
  'Erreur interne du moteur.': ['Internal engine error.', 'Hadisoana anatin’ny motera.'],
  'Message invalide reçu par le moteur.': ['The engine received an invalid message.', 'Nahazo hafatra tsy mety ny motera.'],
  'La demande transmise au moteur est invalide.': ['The request sent to the engine is invalid.', 'Tsy mety ny fangatahana nalefa tany amin’ny motera.'],

  // Demande, noms et destination
  'Indiquez un nom d’archive.': ['Enter an archive name.', 'Omeo anarana ny arisiva.'],
  'Caractères interdits : < > : " / \\ | ? *': ['Forbidden characters: < > : " / \\ | ? *', 'Marika tsy azo ampiasaina: < > : " / \\ | ? *'],
  'Le nom ne peut pas se terminer par un point.': ['The name cannot end with a full stop.', 'Tsy azo faranana amin’ny teboka ny anarana.'],
  'Ce nom est réservé par Windows.': ['This name is reserved by Windows.', 'Natokan’ny Windows io anarana io.'],
  'Le nom est trop long.': ['The name is too long.', 'Lava loatra ny anarana.'],
  'Indiquez un chemin complet.': ['Enter a full path.', 'Omeo ny lalana feno.'],
  'Ce format ne prend pas en charge le chiffrement.': ['This format does not support encryption.', 'Tsy manohana fiarovana tenimiafina io endrika io.'],
  'Un volume doit faire au moins 1 Mo.': ['A volume must be at least 1 MB.', 'Tsy maintsy 1 Mo farafahakeliny ny tapany iray.'],
  'Le dossier de destination n’existe pas.': ['The destination folder does not exist.', 'Tsy misy ny lahatahiry hametrahana.'],
  'La destination n’est pas un dossier.': ['The destination is not a folder.', 'Tsy lahatahiry ny toerana hametrahana.'],
  'Vous n’avez pas le droit d’écrire dans le dossier de destination.': [
    'You are not allowed to write to the destination folder.',
    'Tsy manana alalana hanoratra ao amin’ny lahatahiry hametrahana ianao.',
  ],
  '« {0} » n’existe plus.': ['“{0}” no longer exists.', 'Tsy misy intsony ny « {0} ».'],
  '« {0} » n’est pas lisible.': ['“{0}” cannot be read.', 'Tsy azo vakiana ny « {0} ».'],
  '« {0} » existe déjà dans la destination. Choisissez un autre nom.': [
    '“{0}” already exists in the destination. Choose another name.',
    'Efa misy « {0} » ao amin’ny toerana hametrahana. Misafidiana anarana hafa.',
  ],
  'La création d\'archives {0} n\'est pas prise en charge.': ['Creating {0} archives is not supported.', 'Tsy azo atao ny mamorona arisiva {0}.'],
  'Aucun fichier ni dossier sélectionné.': ['No file or folder selected.', 'Tsy misy rakitra na lahatahiry voafidy.'],
  'Le format {0} ne prend pas en charge le chiffrement.': ['The {0} format does not support encryption.', 'Tsy manohana fiarovana tenimiafina ny endrika {0}.'],
  'Le mot de passe est vide.': ['The password is empty.', 'Foana ny tenimiafina.'],
  'La taille d\'un volume doit être d\'au moins 1 Mio.': ['A volume must be at least 1 MiB.', 'Tsy maintsy 1 Mio farafahakeliny ny tapany iray.'],
  'Nom d\'archive invalide : {#0}.': ['Invalid archive name: {#0}.', 'Tsy mety ny anaran’ny arisiva: {#0}.'],
  'l\'extension ne correspond pas au format': ['the extension does not match the format', 'tsy mifanaraka amin’ny endrika ny tovana'],
  'le nom est vide': ['the name is empty', 'foana ny anarana'],
  'espaces ou points non autorisés': ['spaces or full stops not allowed', 'tsy azo atao ny elanelana na teboka'],
  'il contient un caractère interdit': ['it contains a forbidden character', 'misy marika voarara'],
  'il est trop long': ['it is too long', 'lava loatra'],
  'Dossier de destination invalide : {#0}.': ['Invalid destination folder: {#0}.', 'Tsy mety ny lahatahiry hametrahana: {#0}.'],
  'le chemin n\'est pas absolu': ['the path is not absolute', 'tsy lalana feno'],
  'il est introuvable ou inaccessible': ['it cannot be found or accessed', 'tsy hita na tsy azo idirana'],
  'ce n\'est pas un dossier': ['it is not a folder', 'tsy lahatahiry izany'],

  // Compression
  'L\'espace libre est inférieur au volume source : l\'opération échouera si la compression ne suffit pas.': [
    'Free space is smaller than the source size: the operation will fail if compression is not enough.',
    'Kely noho ny haben’ny loharano ny toerana malalaka: tsy ho tafita ny asa raha tsy ampy ny fanakelezana.',
  ],
  'Une archive du même nom existe déjà dans la destination. Choisissez un autre nom.': [
    'An archive with the same name already exists in the destination. Choose another name.',
    'Efa misy arisiva mitovy anarana ao amin’ny toerana hametrahana. Misafidiana anarana hafa.',
  ],
  'La destination n\'autorise pas l\'écriture. Choisissez un autre dossier.': [
    'The destination is not writable. Choose another folder.',
    'Tsy azo soratana ny toerana hametrahana. Misafidiana lahatahiry hafa.',
  ],
  '« {0} » a été modifié pendant la compression.': ['“{0}” was modified during compression.', 'Novaina nandritra ny fanakelezana ny « {0} ».'],
  'L\'archive créée ne correspond pas aux sources. Elle a été supprimée.': [
    'The archive created does not match the sources. It has been deleted.',
    'Tsy mifanaraka amin’ny loharano ny arisiva noforonina. Voafafa izy.',
  ],
  'format inattendu': ['unexpected format', 'endrika tsy nampoizina'],
  'contenu différent pour « {0} »': ['different content for “{0}”', 'tsy mitovy ny votoatin’ny « {0} »'],
  'somme de contrôle absente': ['missing checksum', 'tsy misy tarehimarika fanamarinana'],
  'entrée absente : « {0} »': ['missing entry: “{0}”', 'singa tsy hita: « {0} »'],
  'Le répertoire temporaire n\'appartient pas à l\'utilisateur courant.': [
    'The temporary folder does not belong to the current user.',
    'Tsy an’ny mpampiasa ankehitriny ny lahatahiry vonjimaika.',
  ],
  'Le répertoire temporaire n\'est pas un chemin absolu.': ['The temporary folder is not an absolute path.', 'Tsy lalana feno ny lahatahiry vonjimaika.'],
  'Manifeste temporaire illisible.': ['Unreadable temporary manifest.', 'Tsy azo vakiana ny lisitra vonjimaika.'],
  'Un chemin source n\'est pas absolu.': ['A source path is not absolute.', 'Misy loharano tsy lalana feno.'],
  'La racine d\'un disque ne peut pas être archivée directement.': [
    'The root of a disk cannot be archived directly.',
    'Tsy azo atao arisiva mivantana ny fototry ny kapila.',
  ],
  'Un fichier source a changé pendant l\'opération.': ['A source file changed during the operation.', 'Niova nandritra ny asa ny rakitra loharano iray.'],
  'La destination se trouve dans un dossier à compresser : l\'archive s\'inclurait elle-même. Choisissez un autre dossier.': [
    'The destination is inside a folder to compress: the archive would include itself. Choose another folder.',
    'Ao anatin’ny lahatahiry hohakelezina ny toerana hametrahana: ho tafiditra ao anatin’ny tenany ny arisiva. Misafidiana lahatahiry hafa.',
  ],
  'Aucun élément à archiver : la sélection est vide, filtrée ou illisible.': [
    'Nothing to archive: the selection is empty, filtered out or unreadable.',
    'Tsy misy hatao arisiva: foana, voasivana na tsy azo vakiana ny voafidy.',
  ],
  'Deux éléments portent le nom « {0} » : l\'un d\'eux est archivé sous « {1} ».': [
    'Two items are named “{0}”: one of them is archived as “{1}”.',
    'Misy singa roa mitovy anarana « {0} »: ny iray natao arisiva hoe « {1} ».',
  ],
  'Élément inaccessible, non archivé : {0}': ['Inaccessible item, not archived: {0}', 'Singa tsy azo idirana, tsy natao arisiva: {0}'],
  'Lien illisible, non archivé : {0}': ['Unreadable link, not archived: {0}', 'Rohy tsy azo vakiana, tsy natao arisiva: {0}'],
  'Fichier spécial (socket, périphérique ou FIFO), non archivé : {0}': [
    'Special file (socket, device or FIFO), not archived: {0}',
    'Rakitra manokana (socket, fitaovana na FIFO), tsy natao arisiva: {0}',
  ],
  'Nom non Unicode converti : {0}': ['Non-Unicode name converted: {0}', 'Anarana tsy Unicode novaina: {0}'],
  'Le caractère « \\ » est remplacé par « _ » dans ce format : {0}': [
    'The “\\” character is replaced with “_” in this format: {0}',
    'Soloina « _ » ny marika « \\ » amin’ity endrika ity: {0}',
  ],
  'Le nom de cet élément n\'est pas en Unicode : renommez-le pour pouvoir l\'archiver.': [
    'The name of this item is not Unicode: rename it to be able to archive it.',
    'Tsy Unicode ny anaran’io singa io: ovay anarana izy vao azo atao arisiva.',
  ],
  '{0} élément(s) inaccessible(s) ne seront pas archivés.': ['{0} inaccessible item(s) will not be archived.', 'Singa {0} tsy azo idirana ka tsy hatao arisiva.'],
  '{0} fichier(s) spécial(aux) ne seront pas archivés.': ['{0} special file(s) will not be archived.', 'Rakitra manokana {0} tsy hatao arisiva.'],
  'Trop de volumes : choisissez une taille de volume plus grande.': [
    'Too many volumes: choose a larger volume size.',
    'Be loatra ny tapany: misafidiana habe lehibe kokoa.',
  ],
  '{0} autres avertissements ne sont pas détaillés.': ['{0} further warnings are not listed.', 'Misy fampitandremana {0} hafa tsy voatanisa.'],

  // Inspection
  '{0} entrée(s) en double : l\'extraction complète sera refusée.': [
    '{0} duplicate entries: full extraction will be refused.',
    'Singa {0} miverina indroa: holavina ny famoahana manontolo.',
  ],
  '{0} fichier(s) spécial(aux) ne seront pas extraits.': ['{0} special file(s) will not be extracted.', 'Rakitra manokana {0} tsy havoaka.'],
  '{0} nom(s) ne diffèrent que par la casse : ils entreront en conflit sous Windows et macOS.': [
    '{0} name(s) differ only by letter case: they will conflict on Windows and macOS.',
    'Anarana {0} tsy samy hafa afa-tsy amin’ny sora-baventy: hifanipaka izy ireo amin’ny Windows sy macOS.',
  ],
  '{0} nom(s) ne sont pas utilisables sous Windows.': ['{0} name(s) cannot be used on Windows.', 'Anarana {0} tsy azo ampiasaina amin’ny Windows.'],
  'Cette archive utilise l\'ancien chiffrement ZipCrypto, qui n\'est plus une protection fiable.': [
    'This archive uses the old ZipCrypto encryption, which is no longer reliable protection.',
    'Mampiasa ny fiarovana ZipCrypto taloha ity arisiva ity, izay tsy azo antoka intsony.',
  ],
  'Le chemin de l\'archive n\'est pas absolu.': ['The archive path is not absolute.', 'Tsy lalana feno ny an’ny arisiva.'],
  'Chemin d\'archive invalide.': ['Invalid archive path.', 'Tsy mety ny lalan’ny arisiva.'],
  'Mot de passe invalide.': ['Invalid password.', 'Tsy mety ny tenimiafina.'],
  'L\'élément choisi n\'est pas un fichier d\'archive.': ['The chosen item is not an archive file.', 'Tsy rakitra arisiva ny singa nofidina.'],
  'Le volume {0} de l\'archive est introuvable.': ['Volume {0} of the archive is missing.', 'Tsy hita ny tapany {0} amin’ny arisiva.'],
  'Ce fichier n\'est pas une archive ZIP, TAR.ZST, TAR.GZ, 7Z ou RAR reconnue.': [
    'This file is not a recognised ZIP, TAR.ZST, TAR.GZ, 7Z or RAR archive.',
    'Tsy arisiva ZIP, TAR.ZST, TAR.GZ, 7Z na RAR fantatra ity rakitra ity.',
  ],
  'La création d\'archives RAR n\'est pas prise en charge.': ['Creating RAR archives is not supported.', 'Tsy azo atao ny mamorona arisiva RAR.'],
  'Mot de passe incorrect, ou données chiffrées endommagées.': ['Wrong password, or damaged encrypted data.', 'Diso ny tenimiafina, na simba ny angona voaaro.'],
  'Cette archive est protégée par un mot de passe.': ['This archive is password-protected.', 'Voaaron’ny tenimiafina ity arisiva ity.'],
  'L\'archive est endommagée ou incomplète.': ['The archive is damaged or incomplete.', 'Simba na tsy feno ny arisiva.'],
  'cible de lien illisible': ['unreadable link target', 'tsy azo vakiana ny kendren’ny rohy'],
  'lien sans cible': ['link without a target', 'rohy tsy misy kendrena'],
  'entrée sans nom': ['entry without a name', 'singa tsy manana anarana'],
  '« {0} » est plus volumineux qu\'annoncé': ['“{0}” is larger than declared', 'lehibe noho ny voalaza ny « {0} »'],
  '« {0} » est incomplet': ['“{0}” is incomplete', 'tsy feno ny « {0} »'],
  'Cette archive ZIP utilise une fonction non prise en charge.': ['This ZIP archive uses an unsupported feature.', 'Mampiasa zavatra tsy raisina ity arisiva ZIP ity.'],
  'Cette archive ZIP utilise une méthode de compression non prise en charge.': [
    'This ZIP archive uses an unsupported compression method.',
    'Mampiasa fomba fanakelezana tsy raisina ity arisiva ZIP ity.',
  ],
  'méthode {0}': ['method {0}', 'fomba {0}'],
  'Écriture de l\'archive ZIP impossible.': ['The ZIP archive could not be written.', 'Tsy azo nosoratana ny arisiva ZIP.'],
  'Écriture de l\'archive 7Z impossible.': ['The 7Z archive could not be written.', 'Tsy azo nosoratana ny arisiva 7Z.'],
  'Cette archive 7Z utilise une méthode non prise en charge.': ['This 7Z archive uses an unsupported method.', 'Mampiasa fomba tsy raisina ity arisiva 7Z ity.'],
  'Un volume de l\'archive RAR est introuvable. Placez tous les volumes dans le même dossier et ouvrez le premier.': [
    'A volume of the RAR archive is missing. Put all volumes in the same folder and open the first one.',
    'Misy tapany amin’ny arisiva RAR tsy hita. Ataovy ao anaty lahatahiry iray ny tapany rehetra ary sokafy ny voalohany.',
  ],
  'Cette version du format RAR n\'est pas prise en charge.': ['This version of the RAR format is not supported.', 'Tsy raisina io kinovan’ny endrika RAR io.'],
  'Ce fichier n\'est pas le premier volume de l\'archive RAR. Ouvrez le premier volume.': [
    'This file is not the first volume of the RAR archive. Open the first volume.',
    'Tsy ny tapany voalohany amin’ny arisiva RAR ity rakitra ity. Sokafy ny tapany voalohany.',
  ],
  'arrêt demandé': ['stop requested', 'nangatahina hijanona'],

  // Limites de sécurité
  'Une limite de sécurité est nulle ou hors bornes.': ['A safety limit is zero or out of range.', 'Aotra na ivelan’ny voafetra ny fetra fiarovana iray.'],
  'Limite de sécurité dépassée : {#0}. L\'opération est refusée.': [
    'Safety limit exceeded: {#0}. The operation is refused.',
    'Mihoatra ny fetra fiarovana: {#0}. Lavina ny asa.',
  ],
  'nom de chemin trop long': ['path name too long', 'lava loatra ny lalana'],
  'arborescence trop profonde': ['folder structure too deep', 'lalina loatra ny rafitry ny lahatahiry'],
  'arborescence trop grande pour être affichée': ['folder structure too large to display', 'lehibe loatra ny rafitry ny lahatahiry ka tsy azo aseho'],
  'cible de lien trop longue': ['link target too long', 'lava loatra ny kendren’ny rohy'],
  'métadonnées TAR trop volumineuses': ['TAR metadata too large', 'lehibe loatra ny metadata TAR'],
  'durée maximale atteinte': ['maximum duration reached', 'tratra ny faharetana farany ambony'],
  'trop d\'entrées dans l\'archive': ['too many entries in the archive', 'be loatra ny singa ao anaty arisiva'],
  'volume décompressé trop important': ['uncompressed size too large', 'lehibe loatra ny habe rehefa avoaka'],
  'taux de compression anormal (archive bombe)': ['abnormal compression ratio (archive bomb)', 'tahan’ny fanakelezana tsy ara-dalàna (arisiva baomba)'],
  'fichier trop volumineux dans l\'archive': ['file too large in the archive', 'misy rakitra lehibe loatra ao anaty arisiva'],
  'mémoire nécessaire à la décompression RAR': ['memory needed to extract the RAR', 'arika ilaina hamoahana ny RAR'],
  'mémoire nécessaire à la décompression 7Z': ['memory needed to extract the 7Z', 'arika ilaina hamoahana ny 7Z'],

  // Chemins dangereux
  'Chemin dangereux dans l\'archive.': ['Dangerous path in the archive.', 'Misy lalana mampidi-doza ao anaty arisiva.'],
  'Chemin dangereux dans l\'archive. L\'opération est refusée.': [
    'Dangerous path in the archive. The operation is refused.',
    'Misy lalana mampidi-doza ao anaty arisiva. Lavina ny asa.',
  ],
  'Chemin dangereux dans l\'archive ({#0}). L\'opération est refusée.': [
    'Dangerous path in the archive ({#0}). The operation is refused.',
    'Misy lalana mampidi-doza ao anaty arisiva ({#0}). Lavina ny asa.',
  ],
  'caractère nul': ['null character', 'marika foana'],
  'chemin absolu': ['absolute path', 'lalana feno'],
  'lettre de lecteur': ['drive letter', 'litera famantarana kapila'],
  'remontée de répertoire': ['parent directory traversal', 'fiakarana amin’ny lahatahiry ambony'],
  'nom terminé par un point ou une espace': ['name ending with a full stop or a space', 'anarana mifarana amin’ny teboka na elanelana'],
  'caractère interdit sous Windows': ['character forbidden on Windows', 'marika voarara amin’ny Windows'],
  'nom réservé sous Windows': ['name reserved on Windows', 'anarana natokan’ny Windows'],
  'Un lien ou un fichier occupe la place d\'un dossier de destination.': [
    'A link or a file is in the place of a destination folder.',
    'Misy rohy na rakitra eo amin’ny toeran’ny lahatahiry hametrahana.',
  ],

  // Extraction
  'Espace disque insuffisant dans la destination pour extraire cette sélection.': [
    'Not enough disk space in the destination to extract this selection.',
    'Tsy ampy ny toerana ao amin’ny kapila hamoahana ny voafidy.',
  ],
  'nécessaire : {0} octets, libre : {1}': ['required: {0} bytes, free: {1}', 'ilaina: oktety {0}, malalaka: {1}'],
  'Aucun élément sélectionné.': ['No item selected.', 'Tsy misy singa voafidy.'],
  'Aucun élément de l\'archive n\'a pu être extrait.': ['No item of the archive could be extracted.', 'Tsy nisy singa azo navoaka tamin’ny arisiva.'],
  'L\'archive contient plusieurs entrées en conflit pour le même chemin. L\'opération est refusée.': [
    'The archive contains conflicting entries for the same path. The operation is refused.',
    'Misy singa mifanipaka amin’ny lalana iray ao anaty arisiva. Lavina ny asa.',
  ],
  'Élément sélectionné absent de l\'archive : {0}': ['Selected item missing from the archive: {0}', 'Tsy ao anaty arisiva ny singa voafidy: {0}'],
  'Lien physique non extrait : « {0} » dépend de « {1} », qui n\'est pas dans la sélection.': [
    'Hard link not extracted: “{0}” depends on “{1}”, which is not in the selection.',
    'Rohy mivantana tsy navoaka: miankina amin’ny « {1} » ny « {0} », saingy tsy voafidy io.',
  ],
  'Lien physique non pris en charge par ce disque, non extrait : {0}': [
    'Hard link not supported by this disk, not extracted: {0}',
    'Rohy mivantana tsy raisin’ity kapila ity, tsy navoaka: {0}',
  ],
  'Lien symbolique non extrait sur ce système : {0} → {1}': ['Symbolic link not extracted on this system: {0} → {1}', 'Rohy tsy navoaka amin’ity rafitra ity: {0} → {1}'],
  'Lien symbolique refusé (il sort du dossier d\'extraction) : {0}': [
    'Symbolic link refused (it leaves the extraction folder): {0}',
    'Rohy nolavina (mivoaka ny lahatahiry famoahana): {0}',
  ],
  'Fichier spécial non extrait : {0}': ['Special file not extracted: {0}', 'Rakitra manokana tsy navoaka: {0}'],
  'Ignoré, un élément existe déjà : {0}': ['Skipped, an item already exists: {0}', 'Nodinganina, efa misy singa: {0}'],
  'Un dossier n\'est jamais remplacé par un fichier, ni l\'inverse : « {0} » est renommé.': [
    'A folder is never replaced with a file, nor the reverse: “{0}” is renamed.',
    'Tsy soloina rakitra mihitsy ny lahatahiry, na ny mifamadika amin’izany: novaina anarana ny « {0} ».',
  ],
  'Renommé pour éviter un conflit : {0} → {1}': ['Renamed to avoid a conflict: {0} → {1}', 'Novaina anarana mba tsy hifanipaka: {0} → {1}'],
  'Trop de fichiers portent déjà ce nom dans la destination.': [
    'Too many files already have this name in the destination.',
    'Be loatra ny rakitra mitondra io anarana io ao amin’ny toerana hametrahana.',
  ],
  'Extraction partielle : {0} fichier(s) publiés, {1} non extraits. Cause : {#2}': [
    'Partial extraction: {0} file(s) published, {1} not extracted. Cause: {#2}',
    'Famoahana tsy feno: rakitra {0} navoaka, {1} tsy tafavoaka. Antony: {#2}',
  ],
  'éléments créés : {0} ; {1}': ['items created: {0}; {1}', 'singa noforonina: {0} ; {1}'],

  // Erreurs du système : « action : cause »
  '{#0} : élément introuvable.': ['{#0}: item not found.', '{#0}: tsy hita ny singa.'],
  '{#0} : permission refusée.': ['{#0}: permission denied.', '{#0}: tsy nahazoana alalana.'],
  '{#0} : espace disque insuffisant.': ['{#0}: not enough disk space.', '{#0}: tsy ampy ny toerana amin’ny kapila.'],
  '{#0} : un élément du même nom existe déjà.': ['{#0}: an item with the same name already exists.', '{#0}: efa misy singa mitovy anarana.'],
  '{#0} : nom trop long ou invalide pour ce disque.': ['{#0}: name too long or invalid for this disk.', '{#0}: lava loatra na tsy mety amin’ity kapila ity ny anarana.'],
  '{#0} : erreur du système.': ['{#0}: system error.', '{#0}: hadisoan’ny rafitra.'],
  'Lecture': ['Reading', 'Famakiana'],
  'Écriture dans la destination': ['Writing to the destination', 'Fanoratana amin’ny toerana hametrahana'],
  'Publication de l\'archive': ['Publishing the archive', 'Famoahana ny arisiva vita'],
  'Lecture d\'un fichier source': ['Reading a source file', 'Famakiana rakitra loharano'],
  'Répertoire temporaire': ['Temporary folder', 'Lahatahiry vonjimaika'],
  'Base de données': ['Database', 'Angona'],
  'Écriture d\'un fichier extrait': ['Writing an extracted file', 'Fanoratana rakitra navoaka'],
  'Écriture des métadonnées': ['Writing metadata', 'Fanoratana ny metadata'],
  'Ouverture de l\'archive': ['Opening the archive', 'Fanokafana ny arisiva'],
  'Création d\'un dossier': ['Creating a folder', 'Famoronana lahatahiry'],
  'Accès à la destination': ['Accessing the destination', 'Fidirana amin’ny toerana hametrahana'],
  'Lecture de la sélection': ['Reading the selection', 'Famakiana ny voafidy'],
  'Lecture de l\'archive': ['Reading the archive', 'Famakiana ny arisiva'],
  'Écriture de l\'archive': ['Writing the archive', 'Fanoratana ny arisiva'],

  // Détails techniques
  'aucun message reçu': ['no message received', 'tsy nisy hafatra voaray'],
  'aucun job en cours': ['no job in progress', 'tsy misy asa mandeha'],
  'ligne trop longue': ['line too long', 'lava loatra ny andalana'],
  'version {0} non prise en charge': ['version {0} not supported', 'tsy raisina ny kinova {0}'],
  '`operation` et `request` sont obligatoires': ['`operation` and `request` are required', 'tsy maintsy misy ny `operation` sy `request`'],
  'type inattendu « {0} »': ['unexpected type “{0}”', 'karazana tsy nampoizina « {0} »'],
  'ligne JSON illisible': ['unreadable JSON line', 'tsy azo vakiana ny andalana JSON'],
  'message sans type': ['message without a type', 'hafatra tsy misy karazana'],
  'version de protocole inattendue': ['unexpected protocol version', 'kinovan’ny protokole tsy nampoizina'],
  'message associé à une autre opération': ['message belonging to another operation', 'hafatra an’ny asa hafa'],
  'message trop volumineux': ['message too large', 'lehibe loatra ny hafatra'],
  'Cette fonction demande une licence valide. Voir Paramètres, section Licence.': [
    'This feature needs a valid licence. See Settings, Licence section.',
    'Mila lisansa manan-kery ity fiasa ity. Jereo ny Fandrindrana, fizarana Lisansa.',
  ],
  'Ce fichier n’est pas une licence authentique de RAUV SOCIETY.': [
    'This file is not a genuine RAUV SOCIETY licence.',
    'Tsy tena lisansan’ny RAUV SOCIETY ity rakitra ity.',
  ],
  'Cette licence est arrivée à expiration.': ['This licence has expired.', 'Lany daty ity lisansa ity.'],
  'Cette licence a été révoquée.': ['This licence has been revoked.', 'Nofoanana ity lisansa ity.'],
  'Cette licence ne couvre pas cette version de l’application.': [
    'This licence does not cover this version of the application.',
    'Tsy mahasahana ity kinovan’ny rindranasa ity ny lisansa.',
  ],
  'Cette licence n’est pas encore valable. Vérifiez la date de l’ordinateur.': [
    'This licence is not valid yet. Check the date of this computer.',
    'Mbola tsy manan-kery ity lisansa ity. Jereo ny datin’ny solosaina.',
  ],
  'Le moteur d’archivage a été modifié ou endommagé : il n’est pas utilisé. Réinstallez Project Archive depuis la page officielle.': [
    'The archive engine was modified or damaged, so it is not used. Reinstall Project Archive from the official page.',
    'Novaina na simba ny motera fanaovana arisiva ka tsy ampiasaina. Avereno apetraka avy amin’ny pejy ofisialy ny Project Archive.',
  ],
};
