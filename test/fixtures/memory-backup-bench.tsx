import React, { useEffect } from 'react';
import { createRoot } from 'react-dom/client';
import { OSProvider, useOS } from '../../context/OSContext';
import { DB, openSpaceDB } from '../../utils/db';
import { saveUserSpaces, installSpaceStorage } from '../../utils/userSpaces';
import { openBackupZip } from '../../utils/backupZipReader';
import { shardFileName } from '../../utils/backupFormat';
import { retrieveMemories } from '../../utils/memoryPalace/pipeline';
import { cosineSimilarity } from '../../utils/memoryPalace/embedding';

function Benchmark() {
    const os = useOS();
    useEffect(() => {
        if (os.characters.length) Object.assign(window, { backupBench: { os, DB, openSpaceDB, saveUserSpaces, openBackupZip, shardFileName, retrieveMemories, cosineSimilarity } });
    }, [os]);
    return null;
}
installSpaceStorage();
createRoot(document.getElementById('root')!).render(<OSProvider><Benchmark /></OSProvider>);
