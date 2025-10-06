import { useEffect, useRef, RefObject } from 'react';

export const useScrollFadeIn = <T extends HTMLElement>(): RefObject<T> => {
    const element = useRef<T>(null);

    useEffect(() => {
        if (!element.current) return;

        const observer = new IntersectionObserver(
            (entries) => {
                entries.forEach((entry) => {
                    if (entry.isIntersecting) {
                        entry.target.classList.add('fade-in-visible');
                        observer.unobserve(entry.target);
                    }
                });
            },
            { threshold: 0.15 } // A bit more of the element should be visible
        );

        observer.observe(element.current);

        return () => {
            if (element.current) {
                // eslint-disable-next-line react-hooks/exhaustive-deps
                observer.unobserve(element.current);
            }
        };
    }, []);

    return element;
};
