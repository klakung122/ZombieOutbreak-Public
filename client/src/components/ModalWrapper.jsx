import Modal from 'react-modal';

Modal.setAppElement('#root');

export default function ModalWrapper({ isOpen, onClose, children }) {
    return (
        <Modal
            isOpen={isOpen}
            onRequestClose={onClose}
            overlayClassName={{
                base: 'popup-overlay',
                afterOpen: 'popup-overlay--after-open',
                beforeClose: 'popup-overlay--before-close',
            }}
            className={{
                base: 'popup-content',
                afterOpen: 'popup-content--after-open',
                beforeClose: 'popup-content--before-close',
            }}
            closeTimeoutMS={200}
            contentLabel="custom modal"
        >
            {children}
        </Modal>
    );
}