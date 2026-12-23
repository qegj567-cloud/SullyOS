import React, {useEffect, useLayoutEffect, useRef, useState} from 'react';
import type {CharacterProfile} from '../../types';
import {petImage, type Motion, type Task} from '../../utils/desktopPet/state';
import {loadPetRuntime, type PetPlayer} from '../../utils/desktopPet/runtime';
import {useBlobRefUrl} from '../../utils/blobRef';
import {recordPetPerformance} from '../../utils/desktopPet/actions';
import {PetEffectOverlay} from './PetEffectSvg';
import type {SongReader} from '../../utils/desktopPet/singAlong';

function PetFigure({
    char,
    talking = false,
    motion = 'idle',
    motionSeq = 0,
    animate = false,
    prepareDrag = false,
    snackIndex = null,
    activeTask = null,
    showEffects = false,
    peekSide = 1,
    gestureSide = 1,
    onStride,
    onMotionEnd,
    liveOnly = animate,
    onPoseReady,
    song,
    onSongStart,
}: {
    char: CharacterProfile;
    talking?: boolean;
    motion?: Motion | string;
    motionSeq?: number;
    animate?: boolean;
    prepareDrag?: boolean;
    snackIndex?: number | null;
    activeTask?: Task | null;
    showEffects?: boolean;
    peekSide?: 1 | -1;
    gestureSide?: 1 | -1;
    onStride?: (fraction:number)=>void;
    onMotionEnd?:()=>void;
    liveOnly?: boolean;
    onPoseReady?: () => void;
    song?: SongReader;
    onSongStart?: (ok:boolean) => void;
}) {
    const host = useRef<HTMLSpanElement>(null);
    const strideRef=useRef(onStride);
    strideRef.current=onStride;
    const endRef=useRef(onMotionEnd);
    endRef.current=onMotionEnd;
    const vector = char.chibiStudio?.vectorPet;
    const [mounted,setMounted]=useState<{vector:NonNullable<typeof vector>;player:PetPlayer|null}>();
    const result=animate && mounted?.vector===vector ? mounted : undefined;
    const player=result?.player;
    const ready=Boolean(player);
    // A vector preview is still while its player loads. Starting the static
    // hop here would interrupt it with a second pose a frame later.
    const animateStatic=animate && (!vector || player===null);
    // Saved thumbnails use the wardrobe's fitted crop. For every animated view,
    // paint the actual rig at its saved scale, or the image if mounting fails.
    const waitingForPose=liveOnly && Boolean(vector) && !result;
    const src=useBlobRefUrl(waitingForPose || ready ? undefined : vector?.img || petImage(char));
    const [failedSrc, setFailedSrc] = useState<string>();

    useEffect(() => {
        setMounted(undefined);
        if (!host.current || !vector || !animate) return;
        const target = document.createElement('span');
        host.current.append(target);
        let live = true;
        let instance:PetPlayer|undefined;
        void loadPetRuntime()
            .then(async runtime => {
                if (!live) return;
                const next = await runtime.mountVectorPet(target, vector.project);
                if (!live) {
                    next.dispose();
                    return;
                }
                instance=next;
                setMounted({vector,player:next});
            })
            .catch(() => {
                if (live) setMounted({vector,player:null});
            });
        return () => {
            live = false;
            instance?.dispose();
            target.remove();
        };
    }, [vector, animate]);

    useEffect(()=>{
        if(prepareDrag)return player?.prepareDrag?.();
    },[player,prepareDrag]);

    useEffect(() => {
        player?.setTalking(talking);
    }, [player, talking]);

    useLayoutEffect(() => {
        if (!player) {
            if(player===null){endRef.current?.();onSongStart?.(false);}
            return;
        }
        const explicit=motion.startsWith('show:');
        const code=explicit?motion.slice(5):motion==='eat' && snackIndex!=null && snackIndex!==7?'eatOther':motion;
        const performed=player.play(
            code==='stepLeft'||code==='stepRight'?'travel':code,
            code==='stepLeft'?-1:code==='peek'?peekSide:gestureSide,
            strideRef.current ? dx=>strideRef.current?.(dx) : undefined,
            endRef.current ? ()=>endRef.current?.() : undefined,
            song,
        );
        // A stale or image-only player can ignore a new motion without
        // installing an end callback. Restore the ledge before first paint.
        if(endRef.current && performed!==true){
            if(code.startsWith('dock:'))player.play('hideChat');
            endRef.current();
        }
        onPoseReady?.();
        onSongStart?.(performed===true);
        if(explicit && performed)recordPetPerformance(1);
    }, [player, motion, motionSeq,snackIndex,peekSide,gestureSide,onPoseReady,song,onSongStart]);

    return (
        <span
            aria-hidden="true"
            data-waiting-for-pose={waitingForPose || undefined}
            className={'pet-figure ' + (animateStatic ? 'pet-static pet-' + (motion==='touch'?'happy':motion) : '')}
        >
            {!ready && !waitingForPose &&
                (src && src !== failedSrc ? (
                    <img src={src} onError={() => setFailedSrc(src)} alt="" draggable={false}/>
                ) : (
                    <span className="pet-initial">{char.name.slice(0, 1)}</span>
                ))}
            <span className="pet-vector" ref={host} style={ready?undefined:{visibility:'hidden'}}/>
            {showEffects && (
                <PetEffectOverlay key={motionSeq} motion={motion} snackIndex={snackIndex} activeTask={activeTask}/>
            )}
        </span>
    );
}

export default React.memo(PetFigure);
